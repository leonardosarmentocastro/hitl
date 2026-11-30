// /hitl:merge-stack — step 4 of a run: the umbrella, once every slice and the wipe MR are in the
// feature branch. Ported from the original `umbrella.mjs`.
//
// Entering the stage, once: the feature branch is rebased onto the base if the base moved (under
// the fingerprint check, pushed with lease), and the stage records `F` (the head it settles on),
// `B` (its fork from the base) and when it settled. A conflict in that rebase is left in progress
// for `continue`: the stage is saved as `conflict` at the unrebased head, entered again by the
// next call (a stale rebase restarts), and settled on the resolved head by `featureResolved`. Then the gate, which is the operator's call:
// - after a wipe merged by this run, on a head it did not rebase, the umbrella's green on the
//   pre-wipe head stands, if the wipe changed nothing outside `docs/superpowers/`; anything else
//   is a hand-over; a head that already holds a base that moved since that green (a rebase whose
//   record was lost) is gated as a rebased head, if its own change outside the docs is the green's;
// - on a head this run rebased, no pipeline or a `skipped` one 2 minutes after the push counts as
//   none (GitLab skips a `[skip ci]` head): the run creates a branch pipeline, once; a created
//   pipeline that is skipped too is a hand-over; until then, `wait` is told when that is;
// - otherwise the umbrella's own pipeline on `F` gates as a slice's does.
// Then the merge, and the final check against the merge commit. The base moving after entry is
// not chased: the final check explains it. A feature head the operator changed after a
// hand-over, still on `B`, is re-baselined with a `rebaseline` write; off it, a hand-over. On
// every call before the merge, a transient doc the feature adds or changes beyond `B` after the
// wipe is a hand-over.
//
// Every record change is saved before the next write. After the merge the feature branch may be
// gone, so a resume works from the recorded `F`, `B` and the MR's merge commit.

import { contains, ensureCommit, fingerprint, forkPoint, git, headOf } from "./git.mjs";
import { finalCheck } from "./finalCheck.mjs";
import { mergeSlice } from "./mergeSlice.mjs";
import { renderProof } from "./proof.mjs";
import { leaveConflict, pushWithLease, rebaseOnto } from "./restack.mjs";

const DOCS = "docs/superpowers/";
const OUTSIDE_DOCS = [".", ":(exclude)docs/superpowers/"];
const CREATE_AFTER_MS = 2 * 60 * 1000;

const short = (sha) => sha.slice(0, 8);

const handover = (message) => ({
  kind: "handover",
  message: message.startsWith("Hand over") ? message : `Hand over: ${message}`,
});

/** The umbrella is merged but this run never reached it: nothing to prove. */
export const mergedOutsideRun = (iid) =>
  handover(
    `!${iid} was merged outside this run before the run reached it: there is no run of it to prove.`,
  );

/** GitLab's message, flattened: a 400 on a pipeline carries `{ base: [...] }`. */
function messageOf(json) {
  const m = json?.message ?? json?.error;
  if (m === undefined || m === null) return "no message";
  if (typeof m === "string") return m;
  if (typeof m === "object") return Object.values(m).flat().join("; ");
  return String(m);
}

const iso = (now) => new Date(now()).toISOString();

/** The record's `umbrella`, or a hand-over. Hook for tests: `beforeFeatureRebase(umbrella)`. */
async function enter(ctx, stack, record) {
  const { dir, save, now, hooks = {} } = ctx;
  const { source: feature, target: base } = stack.umbrella;
  const baseHead = headOf(dir, `origin/${base}`);
  let F = headOf(dir, `origin/${feature}`);
  const u = {
    F: null,
    B: null,
    fingerprint: null,
    rebased: false,
    preWipeGreen: false,
    created: null,
    seenAt: null,
    M: null,
    outcome: null,
    landed: [],
    differing: [],
  };

  if (!contains(dir, baseHead, F)) {
    const fork = forkPoint(dir, F, baseHead);
    u.fingerprint = fingerprint(dir, fork, F);
    await hooks.beforeFeatureRebase?.(u);
    const res = rebaseOnto(dir, F, baseHead, fork, { keep: true });
    if (res.kind === "conflict") {
      record.umbrella = { ...u, F, B: fork, conflict: true, seenAt: iso(now) };
      return leaveConflict(
        { dir, record, save },
        {
          ...res,
          branch: feature,
          onto: baseHead,
          from: F,
          upstream: fork,
          iid: stack.umbrella.iid,
          ontoName: base,
          place: "umbrella",
        },
      );
    }
    const after = fingerprint(dir, forkPoint(dir, res.head, baseHead), res.head);
    if (after !== u.fingerprint) {
      return handover(
        `${feature}'s change is not the same after its rebase onto ${base} (fingerprint ${u.fingerprint.slice(0, 12) || "empty"} became ${after.slice(0, 12) || "empty"}); nothing was pushed. Inspect ${feature} by hand.`,
      );
    }
    const refused = pushWithLease(dir, feature, F, res.head);
    if (refused?.kind === "lease") {
      return handover(
        `someone pushed to ${feature} during the run; nothing was overwritten. Re-run once it is settled.`,
      );
    }
    if (refused) {
      return handover(
        `GitLab declined the push to ${feature}: ${refused.detail}. That branch was not changed; lift the refusal (a push rule or hook), then re-run /hitl:merge-stack.`,
      );
    }
    // Recorded before anything else can stop the run: a re-run must see this push as its own.
    F = res.head;
    record.pushed[feature] = F;
    record.pushedAt[feature] = iso(now);
    record.umbrella = { ...u, F, B: forkPoint(dir, F, baseHead), rebased: true, seenAt: iso(now) };
    await save();
    return null;
  }
  if (record.preWipe && !contains(dir, baseHead, record.preWipe)) {
    // The base moved since the pre-wipe green and the feature branch already holds it: this
    // run's own rebase whose record was lost, or the operator's. Its own change outside the docs
    // must be the green's; then it needs a fresh pipeline, as a rebased head does.
    const own = (head) => fingerprint(dir, forkPoint(dir, head, baseHead), head, OUTSIDE_DOCS);
    if (own(F) !== own(record.preWipe)) {
      return handover(
        `${feature}'s change outside docs/superpowers/ is not the one the umbrella's green on ${short(record.preWipe)} covered, before the wipe MR merged (${base} moved since). Inspect ${feature}, then re-run /hitl:merge-stack.`,
      );
    }
    u.rebased = true;
    record.pushed[feature] = F;
    record.pushedAt[feature] = iso(now);
  } else if (record.preWipe) {
    const outside = git(dir, ["diff", "--name-only", "--no-renames", record.preWipe, F])
      .stdout.split("\n")
      .filter((path) => path && !path.startsWith(DOCS));
    if (outside.length > 0) {
      return handover(
        `${feature} changed ${outside.join(", ")} outside docs/superpowers/ since the umbrella's green on ${short(record.preWipe)}, before the wipe MR merged; that green does not cover it. Inspect ${feature}, then re-run /hitl:merge-stack.`,
      );
    }
    u.preWipeGreen = true;
  }

  u.F = F;
  u.B = forkPoint(dir, F, baseHead);
  u.seenAt = iso(now);
  record.umbrella = u;
  await save();
  return null;
}

/**
 * `continue` finished and pushed the feature branch's rebase onto the base (`onto`), its own
 * change now `fp`: the stage settles on that head as one this run rebased.
 */
export function featureResolved(record, head, onto, fp, now) {
  const u = record.umbrella;
  delete u.conflict;
  Object.assign(u, { F: head, B: onto, fingerprint: fp, rebased: true, seenAt: iso(now) });
}

/**
 * After the wipe MR, the transient docs must not reach the base, whatever the wipe's checks said
 * or whoever pushed since: a file under `docs/superpowers/` the feature branch adds or changes
 * beyond `B` is a hand-over. Files the base already holds as they are are not the feature's.
 */
function docsLeft(dir, stack, record) {
  if (!stack.wipe) return null;
  const { source: feature, target: base } = stack.umbrella;
  const { F, B } = record.umbrella;
  const left = git(dir, ["diff", "--name-status", "--no-renames", B, F, "--", DOCS])
    .stdout.split("\n")
    .filter(Boolean)
    .map((l) => l.split("\t"))
    .filter(([status]) => status !== "D")
    .map(([, path]) => path);
  if (left.length === 0) return null;
  return handover(
    `${feature} still adds or changes ${left.join(", ")} under docs/superpowers/ after the wipe MR !${stack.wipe.iid} merged. On ${feature}, remove each such file ${base} does not have, and give back ${base}'s version of each it does; push, and re-run /hitl:merge-stack.`,
  );
}

/** The feature branch is not at the recorded `F`: re-baseline it if still on `B`, else hand over. */
async function operatorChange(ctx, stack, record) {
  const { dir, save, now } = ctx;
  const { source: feature, target: base } = stack.umbrella;
  const u = record.umbrella;
  const head = headOf(dir, `origin/${feature}`);
  if (head === u.F) return null;
  if (!contains(dir, u.B, head)) {
    return handover(
      `${feature} was changed but is not on ${base} (it no longer contains ${short(u.B)}). Rebuild it on ${base}, push, and re-run /hitl:merge-stack.`,
    );
  }
  record.writes.push({
    kind: "rebaseline",
    branch: feature,
    detail: `changed outside the run: ${short(u.F)} → ${short(head)}`,
    at: iso(now),
  });
  delete record.pushed[feature];
  Object.assign(u, {
    F: head,
    B: forkPoint(dir, head, headOf(dir, `origin/${base}`)),
    rebased: false,
    preWipeGreen: false,
    created: null,
    seenAt: iso(now),
  });
  if (u.fingerprint !== null) u.fingerprint = fingerprint(dir, u.B, head);
  await save();
  return null;
}

/**
 * The umbrella's pipeline on `F`. On a head this run rebased, none (or a skipped one) 2 minutes
 * after the push gets a created branch pipeline, once.
 */
async function verdictOn(ctx, stack, record) {
  const { gitlab, save, now } = ctx;
  const { iid, source: feature } = stack.umbrella;
  const u = record.umbrella;
  const ours = record.pushed[feature] === u.F;
  const pushedAt = ours ? record.pushedAt[feature] : u.seenAt;
  if (u.rebased && ours) {
    const pipeline = (await gitlab.listMrPipelines(iid)).find((p) => p.sha === u.F);
    if (u.created?.sha === u.F) {
      if (pipeline?.id === u.created.id && pipeline.status === "skipped") {
        return handover(
          `GitLab skipped the pipeline created for ${short(u.F)} on !${iid}; start one in GitLab, then re-run.`,
        );
      }
    } else if (!pipeline || pipeline.status === "skipped") {
      const createAt = Date.parse(pushedAt) + CREATE_AFTER_MS;
      // `wait` keeps polling a skipped pipeline until then, rather than coming back at once.
      if (now() < createAt) return { kind: "wait", createAt: new Date(createAt).toISOString() };
      const { status, json } = await gitlab.createPipeline(feature);
      if (status === 400) {
        return handover(
          `GitLab refused to create a pipeline for ${short(u.F)} on !${iid}: ${messageOf(json)}. Start one in GitLab, then re-run.`,
        );
      }
      u.created = { id: json.id, sha: u.F };
      record.writes.push({
        kind: "create-pipeline",
        iid,
        branch: feature,
        detail: `pipeline ${json.id} for ${short(u.F)}: none ran on the rebased head 2 minutes after the push`,
        at: iso(now),
      });
      await save();
      return { kind: "wait" };
    }
  }
  return ctx.verdict(iid, u.F, pushedAt);
}

/** The umbrella's merge commit, read again once if GitLab has not filled it in yet. */
async function mergeCommitOf(ctx, iid) {
  let mr = await ctx.gitlab.getMr(iid);
  if (!(mr.merge_commit_sha ?? mr.squash_commit_sha)) {
    await ctx.sleep?.(2000);
    mr = await ctx.gitlab.getMr(iid);
  }
  return { mr, M: mr.merge_commit_sha ?? mr.squash_commit_sha ?? null };
}

const noMergeCommit = (iid) =>
  handover(
    `!${iid} is merged, but GitLab has not reported its merge commit yet, so the final check cannot run. Re-run /hitl:merge-stack in a minute.`,
  );

/** The merged umbrella: run the final check once, then report it. */
async function finish(ctx, stack, record) {
  const { dir, save } = ctx;
  const { iid, target: base } = stack.umbrella;
  const u = record.umbrella;
  // A stage stuck on its entry conflict never settled on a head to prove.
  if (!u || u.conflict) return mergedOutsideRun(iid);
  if (u.M == null) {
    // Merged, and this run never recorded it: by hand, or the run stopped right after merging.
    const { mr, M } = await mergeCommitOf(ctx, iid);
    if (!M) return noMergeCommit(iid);
    u.M = M;
    u.mergedOutside = true;
    if (mr.sha && mr.sha !== u.F) {
      ensureCommit(dir, mr.sha, `refs/merge-requests/${iid}/head`);
      ensureCommit(dir, u.M, `refs/heads/${base}`);
      u.F = mr.sha;
      u.B = forkPoint(dir, u.F, `${u.M}^1`);
    }
    await save();
  }
  if (u.outcome == null) {
    ensureCommit(dir, u.M, `refs/heads/${base}`);
    ensureCommit(dir, u.F, `refs/merge-requests/${iid}/head`);
    Object.assign(u, finalCheck(dir, { F: u.F, B: u.B, M: u.M }));
    await save();
  }

  const outside = u.mergedOutside
    ? [
        `!${iid} was merged without this run recording it (by hand, or the run stopped right after merging it); the final check ran on ${short(u.F)}.`,
        "",
      ]
    : [];
  const proof = [...renderProof(stack, record), "", `Proof: ${ctx.noteUrl()}`];
  if (u.outcome === "failed") {
    return {
      kind: "failed",
      message: [
        `FAILED: the final check on !${iid} found work missing from ${base}.`,
        `- !${iid} is merged into ${base}.`,
        u.differing.length > 0
          ? `- These files differ from the feature branch's tree (${short(u.F)}): ${u.differing.join(", ")}`
          : `- No file the stack touched differs from the feature branch's tree (${short(u.F)}); the merge brought in other changes.`,
        `- Reverting the merge commit ${u.M} in GitLab undoes the whole stack.`,
        "",
        ...outside,
        ...proof,
      ].join("\n"),
    };
  }
  return { kind: "done", message: [...outside, ...proof].join("\n") };
}

/**
 * @param {{ gitlab: object; dir: string; save: () => Promise<void>; now: () => number;
 *   sleep?: (ms: number) => Promise<void>; hooks?: object; noteUrl: () => string;
 *   red: (iid: number, sha: string, verdict: object) => object;
 *   verdict: (iid: number, sha: string, pushedAt?: string) => Promise<{ kind: string;
 *   message?: string }> }} ctx
 * @returns {Promise<{ kind: "wait" | "handover" | "conflict" | "red" | "done" | "failed";
 *   message: string;
 *   iid?: number; sha?: string }>}
 */
export async function umbrellaStep(ctx, stack, record) {
  const { iid, target: base } = stack.umbrella;
  if (stack.umbrella.state === "merged") return finish(ctx, stack, record);

  if (record.umbrella) {
    const changed = await operatorChange(ctx, stack, record);
    if (changed) return changed;
  }
  if (!record.umbrella || record.umbrella.conflict) {
    const stuck = await enter(ctx, stack, record);
    if (stuck) return stuck;
  }
  const left = docsLeft(ctx.dir, stack, record);
  if (left) return left;

  const u = record.umbrella;
  if (!u.preWipeGreen) {
    const verdict = await verdictOn(ctx, stack, record);
    if (verdict.kind === "handover") return verdict;
    if (verdict.kind === "red") return ctx.red(iid, u.F, verdict);
    if (verdict.kind === "wait") {
      return {
        kind: "wait",
        message: `Waiting for the umbrella's pipeline on !${iid} (${short(u.F)}).`,
        iid,
        sha: u.F,
        ...(verdict.createAt ? { createAt: verdict.createAt } : {}),
      };
    }
  }

  const merged = await mergeSlice(
    { gitlab: ctx.gitlab, dir: ctx.dir, feature: base, sleep: ctx.sleep },
    { iid, sha: u.F },
  );
  if (merged.kind === "refused") return handover(merged.message);
  const { M } = await mergeCommitOf(ctx, iid);
  if (!M) return noMergeCommit(iid);
  u.M = M;
  await ctx.save();
  return finish(ctx, stack, record);
}
