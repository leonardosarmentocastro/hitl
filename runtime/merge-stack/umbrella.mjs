// /hitl:merge-stack — step 4 of a run: the umbrella, once every slice and the wipe MR are in the
// feature branch. Ported from the original `umbrella.mjs`, without its conflict-resolution path
// (that is the fixing slice's): a conflict here is a hand-over.
//
// Entering the stage, once: the feature branch is rebased onto the base if the base moved (under
// the fingerprint check, pushed with lease), and the stage records `F` (the head it settles on),
// `B` (its fork from the base) and when it settled. Then the gate, which is the operator's call:
// - after a wipe merged by this run, on a head it did not rebase, the umbrella's green on the
//   pre-wipe head stands, if the wipe changed nothing outside `docs/superpowers/`; anything else
//   is a hand-over;
// - on a head this run rebased, no pipeline or a `skipped` one 2 minutes after the push counts as
//   none (GitLab skips a `[skip ci]` head): the run creates a branch pipeline, once; a created
//   pipeline that is skipped too is a hand-over;
// - otherwise the umbrella's own pipeline on `F` gates as a slice's does.
// Then the merge, and the final check against the merge commit. The base moving after entry is
// not chased: the final check explains it. A feature head the operator changed after a
// hand-over, still on `B`, is re-baselined with a `rebaseline` write; off it, a hand-over.
//
// Every record change is saved before the next write. After the merge the feature branch may be
// gone, so a resume works from the recorded `F`, `B` and the MR's merge commit.

import { contains, ensureCommit, fingerprint, forkPoint, git, headOf } from "./git.mjs";
import { finalCheck } from "./finalCheck.mjs";
import { mergeSlice } from "./mergeSlice.mjs";
import { renderProof } from "./proof.mjs";
import { pushWithLease, rebaseOnto } from "./restack.mjs";

const DOCS = "docs/superpowers/";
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
    const res = rebaseOnto(dir, F, baseHead, fork);
    if (res.kind === "conflict") {
      return handover(
        `rebasing ${feature} onto ${base} conflicts in ${res.files.join(", ")}; nothing was pushed. Merge ${base} into ${feature} by hand, resolve, push, and re-run /hitl:merge-stack.`,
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
    F = res.head;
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

  if (stack.wipe) {
    // Whatever the wipe's own checks said, or a run that stopped before recording them: the
    // transient docs must not reach the base.
    const left = git(dir, ["ls-tree", "-r", "--name-only", F, "--", DOCS])
      .stdout.split("\n")
      .filter(Boolean);
    if (left.length > 0) {
      return handover(
        `${feature} still holds ${left.join(", ")} under docs/superpowers/ after the wipe MR !${stack.wipe.iid} merged. Remove them from ${feature}, push, and re-run /hitl:merge-stack.`,
      );
    }
  }

  u.F = F;
  u.B = forkPoint(dir, F, baseHead);
  u.seenAt = iso(now);
  record.umbrella = u;
  await save();
  return null;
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
      if (now() - Date.parse(pushedAt) < CREATE_AFTER_MS) return { kind: "wait" };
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
  if (!u) return mergedOutsideRun(iid);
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
 *   verdict: (iid: number, sha: string, pushedAt?: string) => Promise<{ kind: string;
 *   message?: string }> }} ctx
 * @returns {Promise<{ kind: "wait" | "handover" | "done" | "failed"; message: string;
 *   iid?: number; sha?: string }>}
 */
export async function umbrellaStep(ctx, stack, record) {
  const { iid, target: base } = stack.umbrella;
  if (stack.umbrella.state === "merged") return finish(ctx, stack, record);

  if (record.umbrella) {
    const changed = await operatorChange(ctx, stack, record);
    if (changed) return changed;
  } else {
    const stuck = await enter(ctx, stack, record);
    if (stuck) return stuck;
  }

  const u = record.umbrella;
  if (!u.preWipeGreen) {
    const verdict = await verdictOn(ctx, stack, record);
    if (verdict.kind === "handover") return verdict;
    if (verdict.kind === "wait") {
      return {
        kind: "wait",
        message: `Waiting for the umbrella's pipeline on !${iid} (${short(u.F)}).`,
        iid,
        sha: u.F,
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
