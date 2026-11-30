// /hitl:merge-stack — `next`: one step of a run. A state machine with no local state: each call
// reads the stack and the run record from GitLab, makes writes until it must wait for a pipeline
// or hand over, and returns that step.
//
// Order of work per call: preflight → load or create the run record → branches changed outside
// the run → greens → the restack on the base (before the first merge only: the base moving later
// is the umbrella stage's) → the resume check → per slice, bottom up: restack onto the feature
// branch and retarget, wait for green, merge, check the feature branch's tree → the umbrella's
// own green on the feature head → the wipe MR (`wipe.mjs`) → the umbrella and the final check
// (`umbrella.mjs`), with the wipe's own resume check first. Every record change is saved before
// the next write; a fix or a resolution is saved as pending before its push, and one a failure
// left pending is finished first (`ownPush.mjs`). A merged umbrella skips straight to its final
// check. A run that ends `done` or `failed`, or finds the umbrella merged outside the run, removes
// its worktree.
//
// A restack conflict is left in progress for `continue` (`resolve.mjs`) in three places only:
// the restack on the base, a slice's restack after a fix the run made on the slice below, and
// the feature branch's rebase onto a moved base (`umbrella.mjs`); any other is a hand-over. A
// rebase a session left stopped is aborted here and its restack starts again. A red pipeline is a
// `red` step for up to three fixes per MR (`fixes.mjs`), then a hand-over.

import { existsSync } from "node:fs";
import { join } from "node:path";

import { unborrow } from "./borrow.mjs";
import {
  closeWorktree,
  contains,
  ensureCommit,
  forkPoint,
  headOf,
  openWorktree,
  treeOf,
  worktreeName,
  worktreePath,
} from "./git.mjs";
import { MAX_FIXES, failedJobs, fixOf, redStep } from "./fixes.mjs";
import { commitOf, mergeSlice, retargetNext } from "./mergeSlice.mjs";
import { settlePushes } from "./ownPush.mjs";
import { preflightStep, readStack } from "./preflight.mjs";
import { renderProof } from "./proof.mjs";
import {
  baseline,
  chainOf,
  leaveConflict,
  needsRestack,
  pushWithLease,
  rebaseOnto,
  reconcile,
  restackAll,
  snapOf,
} from "./restack.mjs";
import { loadRecord, newRecord, saveRecord } from "./runRecord.mjs";
import { mergedOutsideRun, umbrellaStep } from "./umbrella.mjs";
import { wipeStep } from "./wipe.mjs";

/** Not red: nothing failed, so there is nothing to fix. */
const STOPPED = new Set(["canceled", "skipped"]);
const TIMEOUT_MS = 60 * 60 * 1000;

const short = (sha) => sha.slice(0, 8);

const handover = (message, extra = {}) => ({
  kind: "handover",
  message: message.startsWith("Hand over") ? message : `Hand over: ${message}`,
  ...extra,
});

/** Add the tree of every green pipeline of every open slice to `greens`. */
async function collectGreens(gitlab, dir, open, record) {
  let added = false;
  for (const slice of open) {
    for (const p of await gitlab.listMrPipelines(slice.iid)) {
      if (p.status !== "success") continue;
      let tree;
      try {
        tree = treeOf(dir, p.sha);
      } catch {
        continue; // a commit this repository never fetched: nothing to reuse
      }
      if (!record.greens.includes(tree)) {
        record.greens.push(tree);
        added = true;
      }
    }
  }
  return added;
}

/**
 * What the pipeline of `iid` for `sha` says: green, red (failed, with its failed jobs), wait, or
 * hand over. Canceled and skipped hand over (nothing failed to fix); on a fix this run pushed
 * (`fix`), a skipped one asks for the pipeline to be re-run, and is not another attempt. No
 * pipeline yet, `manual`, or any running status waits, for at most 60 minutes from the
 * pipeline's `created_at`, or, with no pipeline, from `pushedAt` (when this run pushed `sha`,
 * else when it first saw `sha` waiting).
 */
async function pipelineVerdict(gitlab, iid, sha, now, pushedAt, fix = null) {
  const pipeline = (await gitlab.listMrPipelines(iid)).find((p) => p.sha === sha);
  if (!pipeline) {
    if (pushedAt && now() - Date.parse(pushedAt) > TIMEOUT_MS) {
      return handover(
        `no pipeline appeared on !${iid} for ${short(sha)} in 60 minutes. Start one on the branch and re-run /hitl:merge-stack.`,
      );
    }
    return { kind: "wait" };
  }
  if (pipeline.status === "success") return { kind: "green" };
  if (fix && pipeline.status === "skipped") {
    return handover(
      `GitLab skipped the pipeline of fix ${fix.n}/${MAX_FIXES} on !${iid} (${short(sha)}), so it was never checked: re-run the pipeline in GitLab, then re-run /hitl:merge-stack.`,
    );
  }
  if (STOPPED.has(pipeline.status)) {
    return handover(
      `the pipeline on !${iid} (${short(sha)}) was ${pipeline.status}: re-run it in GitLab, then re-run /hitl:merge-stack.`,
    );
  }
  if (pipeline.status === "failed") {
    const { id, status } = pipeline;
    return { kind: "red", pipeline: { id, status, jobs: await failedJobs(gitlab, id) } };
  }
  if (now() - Date.parse(pipeline.created_at) > TIMEOUT_MS) {
    return handover(`pipeline ${pipeline.id} on !${iid} still running after 60 minutes.`);
  }
  return { kind: "wait" };
}

/** The feature branch lost or gained content in a merge: stop until it is restored. */
const landedHandover = (iid, feature, sha) =>
  handover(
    `!${iid} landed with different contents than its branch. Restore ${feature} so its tree matches !${iid}'s head (${short(sha)}), push it, and re-run.`,
  );

function restackHandover(res) {
  if (res.kind === "lease") {
    return handover(
      `someone pushed to ${res.branch} during the run; nothing was overwritten. Re-run once it is settled.`,
    );
  }
  if (res.kind === "refused") {
    return handover(
      `GitLab declined the push to ${res.branch}: ${res.detail}. That branch was not changed; lift the refusal (a push rule or hook), then re-run /hitl:merge-stack.`,
    );
  }
  if (res.kind === "dropped") {
    const named = res.commits.map((c) => `${c.sha ? short(c.sha) : "?"} ${c.subject}`).join(", ");
    return handover(
      `${res.branch} was pushed outside the run and no longer holds ${named}. Restore the commits, or re-run with --accept-drop to adopt the push.`,
      { dropped: { branch: res.branch, commits: res.commits } },
    );
  }
  return handover(res.detail);
}

/**
 * @param {{ gitlab: object; repoRoot: string; umbrellaIid: number; webBase?: string;
 *   acceptDrop?: boolean; now?: () => number; sleep?: (ms: number) => Promise<void>;
 *   hooks?: object }} ctx
 * @returns {Promise<{ kind: "pause-drafts" | "handover" | "wait" | "conflict" | "red" | "done" |
 *   "failed";
 *   message: string; iid?: number; sha?: string }>}
 */
export async function next(ctx) {
  const { repoRoot, umbrellaIid } = ctx;
  const dir = { path: null };
  const step = await run(ctx, dir);
  // An umbrella merged outside the run is terminal too: no re-run gets further.
  const terminal =
    step.kind === "done" ||
    step.kind === "failed" ||
    (step.kind === "handover" && step.message === mergedOutsideRun(umbrellaIid).message);
  if (terminal && dir.path) {
    closeWorktree(repoRoot, dir.path);
  }
  return step;
}

async function run(ctx, opened) {
  const { gitlab, repoRoot, umbrellaIid, acceptDrop = false, now = Date.now } = ctx;
  const webBase = ctx.webBase ?? "";
  const stamp = () => new Date(now()).toISOString();

  // Setup files a crashed session left copied into the worktree go first, before any push.
  const leftover = worktreePath(worktreeName(repoRoot, umbrellaIid));
  if (existsSync(join(leftover, ".git"))) unborrow(leftover);

  const stack = await readStack(gitlab, umbrellaIid);
  const umbrellaMerged = stack.umbrella.state === "merged";
  if (!umbrellaMerged) {
    const pre = preflightStep(stack, webBase);
    if (pre.kind !== "plan") return pre;
  }

  const feature = stack.umbrella.source;
  const dir = openWorktree(repoRoot, worktreeName(repoRoot, umbrellaIid));
  opened.path = dir;
  const loaded = await loadRecord(gitlab, umbrellaIid);
  if (umbrellaMerged && !loaded) return mergedOutsideRun(umbrellaIid);
  const last = stack.slices[stack.merged - 1];
  if (last && !umbrellaMerged) {
    ensureCommit(dir, last.sha, `refs/merge-requests/${last.iid}/head`);
  }
  const record = loaded?.data ?? newRecord(baseline(dir, stack), stack.facts);
  // Absent from records written before the umbrella stage existed.
  record.preWipe ??= null;
  record.umbrella ??= null;
  record.resolved ??= [];
  record.fixes ??= [];
  record.attempts ??= {};
  let noteId = loaded?.noteId ?? null;
  const save = async () => {
    noteId = await saveRecord(gitlab, umbrellaIid, noteId, record, renderProof(stack, record));
  };
  // A fix or a resolution this run pushed before a failure kept it from being recorded is
  // recorded now, as the run's own, and its notes posted.
  if (loaded) await settlePushes(gitlab, dir, stack, record, save, now);
  // A rebase the record left in progress was aborted by `openWorktree`: a session that died
  // mid-resolution restarts that restack.
  const stale = Boolean(record.rebaseInProgress);
  record.rebaseInProgress = null;
  if (!loaded || stale) await save();

  const umbrellaCtx = {
    gitlab,
    dir,
    save,
    now,
    sleep: ctx.sleep,
    hooks: ctx.hooks,
    verdict: (iid, sha, pushedAt) =>
      pipelineVerdict(gitlab, iid, sha, now, pushedAt, fixOf(record, umbrellaIid, iid, sha)),
    red: (iid, sha, { pipeline }) => redStep({ dir, record, umbrellaIid }, { iid, sha, pipeline }),
    noteUrl: () => `${webBase}/-/merge_requests/${umbrellaIid}#note_${noteId}`,
  };
  if (umbrellaMerged) return umbrellaStep(umbrellaCtx, stack, record);

  const open = stack.slices.filter((s) => s.state === "opened");
  const links = chainOf(stack);
  const linkOf = (branch) => links.find((l) => l.branch === branch);
  const remote = (branch) => headOf(dir, `origin/${branch}`);

  // Branches changed outside the run after a hand-over. The feature branch moves with every
  // merge, so it is only checked before the first one.
  const checked = stack.merged === 0 ? links : links.slice(1);
  const heads = {
    [stack.umbrella.target]: remote(stack.umbrella.target),
    [feature]: remote(feature),
  };
  for (const { branch } of checked) heads[branch] = remote(branch);
  const before = record.writes.length;
  const changed = reconcile(dir, checked, record, heads, { acceptDrop, now });
  if (changed) return restackHandover(changed);
  if (record.writes.length !== before) await save();

  if (await collectGreens(gitlab, dir, open, record)) await save();

  if (stack.merged === 0 && needsRestack(dir, stack)) {
    const res = await restackAll(dir, stack, record, {
      acceptDrop,
      keepConflict: true,
      now,
      onPushed: async (branch) => {
        record.pushedAt[branch] = stamp();
        await save();
      },
    });
    if (res.kind === "conflict") {
      const { iid, parent } = linkOf(res.branch);
      return leaveConflict(
        { dir, record, save },
        {
          ...res,
          iid: iid === "feature" ? umbrellaIid : iid,
          ontoName: parent,
          place: "restack",
        },
      );
    }
    if (res.kind !== "ok") return restackHandover(res);
    record.t0 = res.t0;
    await save();
  } else if (record.t0 === null && open.length > 0) {
    record.t0 = treeOf(dir, remote(open[open.length - 1].source));
    await save();
  }

  // Resume: a merged slice of this run whose tree check was never recorded.
  if (
    last &&
    record.baseline.slices[last.source] &&
    !record.merges.some((m) => m.iid === last.iid)
  ) {
    const tree = treeOf(dir, `origin/${feature}`);
    const ok = tree === treeOf(dir, last.sha);
    const commit = commitOf(await gitlab.getMr(last.iid));
    record.merges.push({ iid: last.iid, head: last.sha, commit, tree, ok });
    await save();
    if (!ok) return landedHandover(last.iid, feature, last.sha);
  }

  // A failed tree check holds until the operator restores the feature branch.
  const lastCheck = last && record.merges.find((m) => m.iid === last.iid);
  if (lastCheck && !lastCheck.ok) {
    const tree = treeOf(dir, `origin/${feature}`);
    if (tree !== treeOf(dir, lastCheck.head)) {
      return landedHandover(last.iid, feature, lastCheck.head);
    }
    lastCheck.tree = tree;
    lastCheck.ok = true;
    lastCheck.restored = true;
    await save();
  }

  let previous = last?.sha ?? null;
  let previousIid = last?.iid ?? null;
  for (const slice of open) {
    const branch = slice.source;
    let head = remote(branch);
    const featureHead = remote(feature);
    if (!contains(dir, featureHead, head)) {
      // From the head it sits on, as recorded: the slice below's merged head may be a later
      // restack of it, and replaying from their merge base would replay its own commits.
      const base = snapOf(record, linkOf(branch));
      const upstream =
        base && contains(dir, base.fork, head)
          ? base.fork
          : forkPoint(dir, head, previous ?? featureHead);
      // Only a fix the run made on the slice below can make this rebase conflict (it may touch
      // lines this slice changes): that one is left for resolving.
      const fixedBelow = record.fixes.some((f) => f.iid === previousIid);
      const res = rebaseOnto(dir, head, featureHead, upstream, { keep: fixedBelow });
      if (res.kind === "conflict" && fixedBelow) {
        return leaveConflict(
          { dir, record, save },
          {
            ...res,
            branch,
            onto: featureHead,
            from: head,
            upstream,
            iid: slice.iid,
            ontoName: feature,
            place: "slice",
          },
        );
      }
      if (res.kind === "conflict") {
        const conflict = `restacking ${branch} onto ${feature} conflicts in ${res.files.join(", ")}.`;
        // A fix the run made on a lower slice, not the one directly below, is still the likely
        // cause; only the slice below's own is left for resolving.
        const lower = record.fixes.filter((f) => record.merges.some((m) => m.iid === f.iid));
        if (lower.length > 0) {
          const named = lower.map((f) => `!${f.iid} (${short(f.sha)})`).join(", ");
          return handover(
            `${conflict} ${feature} holds this run's fix on ${named}, the likely cause: inspect it by hand.`,
          );
        }
        return handover(
          `${conflict} ${feature} holds exactly the merged slice's tree, so this is not a squash conflict: inspect it by hand.`,
        );
      }
      const refused = pushWithLease(dir, branch, head, res.head);
      if (refused) return restackHandover(refused);
      head = res.head;
      record.pushed[branch] = head;
      if (base) base.fork = featureHead;
      record.pushedAt[branch] = stamp();
      await save();
    }
    if (previous !== null && (await retargetNext({ gitlab, now }, slice, feature, record))) {
      await save();
    }

    // A fix gets its own green: its tree may match an older green one.
    const fix = fixOf(record, umbrellaIid, slice.iid, head);
    if (fix || !record.greens.includes(treeOf(dir, head))) {
      // The 60 minutes run from this run's push of `head`, else from when it first saw `head`
      // waiting (a head it never pushed: the base did not move, or the operator pushed it).
      record.waitingSince ??= {};
      const pushedAt =
        record.pushed[branch] === head ? record.pushedAt[branch] : record.waitingSince[head];
      const verdict = await pipelineVerdict(gitlab, slice.iid, head, now, pushedAt, fix);
      if (verdict.kind === "handover") return verdict;
      if (verdict.kind === "red") {
        return redStep(
          { dir, record, umbrellaIid },
          { iid: slice.iid, sha: head, pipeline: verdict.pipeline },
        );
      }
      if (verdict.kind === "wait") {
        if (pushedAt === undefined) {
          record.waitingSince[head] = stamp();
          await save();
        }
        return {
          kind: "wait",
          message: `Waiting for the pipeline on !${slice.iid} (${short(head)}).`,
          iid: slice.iid,
          sha: head,
        };
      }
    }

    const merged = await mergeSlice(
      { gitlab, dir, feature, sleep: ctx.sleep },
      { iid: slice.iid, sha: head },
    );
    if (merged.kind === "refused") return handover(merged.message);
    record.merges.push({
      iid: slice.iid,
      head,
      commit: merged.commit,
      tree: merged.tree,
      ok: merged.ok,
    });
    await save();
    if (!merged.ok) return landedHandover(slice.iid, feature, head);
    previous = head;
    previousIid = slice.iid;
  }

  // Resume: the wipe MR this run merged (it saved `preWipe` first) whose tree check was never
  // recorded.
  if (
    stack.wipe?.state === "merged" &&
    record.preWipe &&
    !record.merges.some((m) => m.iid === stack.wipe.iid)
  ) {
    const { iid, sha } = stack.wipe;
    ensureCommit(dir, sha, `refs/merge-requests/${iid}/head`);
    const tree = treeOf(dir, `origin/${feature}`);
    const ok = tree === treeOf(dir, sha);
    const commit = commitOf(await gitlab.getMr(iid));
    record.merges.push({ iid, head: sha, commit, tree, ok });
    await save();
    if (!ok) return landedHandover(iid, feature, sha);
  }

  // A failed tree check of the wipe MR holds until the operator restores the feature branch.
  const wipeCheck = stack.wipe && record.merges.find((m) => m.iid === stack.wipe.iid);
  if (wipeCheck && !wipeCheck.ok) {
    const tree = treeOf(dir, `origin/${feature}`);
    if (tree !== treeOf(dir, wipeCheck.head)) {
      return landedHandover(stack.wipe.iid, feature, wipeCheck.head);
    }
    wipeCheck.tree = tree;
    wipeCheck.ok = true;
    wipeCheck.restored = true;
    await save();
  }

  if (stack.wipe?.state === "opened") {
    // The umbrella's own green on the feature head, which holds every slice, before the wipe.
    const head = remote(feature);
    record.waitingSince ??= {};
    const pushedAt =
      record.pushed[feature] === head ? record.pushedAt[feature] : record.waitingSince[head];
    const fix = fixOf(record, umbrellaIid, umbrellaIid, head);
    const verdict = await pipelineVerdict(gitlab, umbrellaIid, head, now, pushedAt, fix);
    if (verdict.kind === "handover") return verdict;
    if (verdict.kind === "red") {
      return redStep(
        { dir, record, umbrellaIid },
        { iid: umbrellaIid, sha: head, pipeline: verdict.pipeline },
      );
    }
    if (verdict.kind === "wait") {
      if (pushedAt === undefined) {
        record.waitingSince[head] = stamp();
        await save();
      }
      return {
        kind: "wait",
        message: `Waiting for the umbrella's pipeline on !${umbrellaIid} (${short(head)}) before the wipe MR !${stack.wipe.iid} merges.`,
        iid: umbrellaIid,
        sha: head,
      };
    }
    const wiped = await wipeStep({ gitlab, dir, save, now, sleep: ctx.sleep }, stack, record);
    if (wiped.kind !== "merged") return wiped;
  }

  return umbrellaStep(umbrellaCtx, stack, record);
}
