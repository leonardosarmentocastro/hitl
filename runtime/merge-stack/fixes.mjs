// /hitl:merge-stack — red pipelines: up to three fixes per MR before handing over. Ported from
// the original `fixes.mjs`.
//
// `next` answers a red pipeline with a `red` step (the worktree checked out on the red head, the
// failing jobs listed); Claude reads the logs (`job-log`), commits one fix in the worktree and
// calls `fixed`, which pushes it, counts the attempt in the run record (so the count survives a
// resume), lists it, and notes it on the MR. The umbrella counts under the key `"father"`.

import {
  contains,
  fingerprint,
  git,
  headOf,
  openWorktree,
  perCommitPatchIds,
  worktreeName,
} from "./git.mjs";
import { copiedPaths, presentCopies } from "./borrow.mjs";
import { readStack } from "./preflight.mjs";
import { renderProof } from "./proof.mjs";
import { pushWithLease } from "./restack.mjs";
import { loadRecord, saveRecord } from "./runRecord.mjs";

export const MAX_FIXES = 3;

/** A fix commit's subject: `fix(merge-stack): <what broke> — <what changed>`. */
const FIX_SUBJECT = /^fix\(merge-stack\): \S.*? — \S/;

const short = (sha) => sha.slice(0, 8);

/** The record's key for an MR: its iid, or `"father"` for the umbrella. */
const keyOf = (iid, umbrellaIid) => (iid === umbrellaIid ? "father" : String(iid));

/** How `record.fixes` names the MR a fix is on. */
const fixIid = (iid, umbrellaIid) => (iid === umbrellaIid ? "father" : iid);

const handover = (message) => ({ kind: "handover", message: `Hand over: ${message}` });

/** The failed jobs of `pipelineId` that may not fail, as `{ id, name }`. */
export async function failedJobs(gitlab, pipelineId) {
  return (await gitlab.getPipelineJobs(pipelineId))
    .filter((j) => j.status === "failed" && !j.allow_failure)
    .map(({ id, name }) => ({ id, name }));
}

const jobList = (jobs) =>
  jobs.length > 0 ? `; failed jobs: ${jobs.map((j) => j.name).join(", ")}` : "";

/**
 * The fix this run pushed as `sha` on `iid`, numbered, or null: a fix's skipped pipeline is a
 * hand-over of its own (nothing failed, and it is not another attempt).
 */
export function fixOf(record, umbrellaIid, iid, sha) {
  const mine = (record.fixes ?? []).filter((f) => f.iid === fixIid(iid, umbrellaIid));
  const at = mine.findIndex((f) => f.sha === sha);
  return at === -1 ? null : { n: at + 1, sha };
}

/**
 * `next`'s answer to a red pipeline on `sha`: a `red` step with the worktree checked out
 * (detached) on it, or, after three fixes, a hand-over listing them.
 * @param {{ dir: string; record: object; umbrellaIid: number }} run
 * @param {{ iid: number; sha: string; pipeline: { id: number; status: string;
 *   jobs: { id: number; name: string }[] } }} red
 */
export function redStep({ dir, record, umbrellaIid }, { iid, sha, pipeline }) {
  const attempts = record.attempts[keyOf(iid, umbrellaIid)] ?? 0;
  const what = `pipeline ${pipeline.id} on !${iid} (${short(sha)}) is ${pipeline.status}${jobList(pipeline.jobs)}`;
  if (attempts >= MAX_FIXES) {
    const shas = record.fixes
      .filter((f) => f.iid === fixIid(iid, umbrellaIid))
      .map((f) => short(f.sha));
    return handover(
      `${what}, after three fixes (${shas.join(", ")}). Fix it on the branch by hand, then re-run /hitl:merge-stack.`,
    );
  }
  git(dir, ["checkout", "--quiet", "--force", "--detach", sha]);
  const attempt = attempts + 1;
  return {
    kind: "red",
    message: `The ${what}. Fix ${attempt}/${MAX_FIXES}: commit one fix in ${dir}, then run fixed.`,
    iid,
    sha,
    worktree: dir,
    attempt,
    jobs: pipeline.jobs,
  };
}

/**
 * `fixed`: push the one commit Claude made on top of the red head in the worktree, and record it.
 * @param {{ gitlab: object; repoRoot: string; umbrellaIid: number; now?: () => number }} ctx
 * @param {{ iid: number; summary: string }} fix
 * @returns {Promise<object>} `wait` on the new head; `red` again when the worktree does not hold
 *   exactly one new commit; or a hand-over (among others, when the head's latest pipeline has not
 *   failed)
 */
export async function recordFix(ctx, { iid, summary }) {
  const { gitlab, repoRoot, umbrellaIid, now = Date.now } = ctx;
  const stack = await readStack(gitlab, umbrellaIid);
  const feature = stack.umbrella.source;
  const slice = stack.slices.find((s) => s.iid === iid && s.state === "opened");
  if (iid !== umbrellaIid && !slice) {
    return handover(`!${iid} is not an open MR of this stack.`);
  }
  const branch = slice?.source ?? feature;
  const loaded = await loadRecord(gitlab, umbrellaIid);
  if (!loaded) return handover(`no run of !${umbrellaIid} to record a fix in.`);
  const record = loaded.data;
  record.attempts ??= {};
  record.fixes ??= [];
  record.pushedAt ??= {};
  const key = keyOf(iid, umbrellaIid);
  const attempts = record.attempts[key] ?? 0;
  if (attempts >= MAX_FIXES) {
    return handover(`!${iid} already had ${MAX_FIXES} fixes.`);
  }

  const dir = openWorktree(repoRoot, worktreeName(repoRoot, umbrellaIid));
  const red = headOf(dir, `origin/${branch}`);
  // The latest pipeline for the head (GitLab lists the newest first).
  const pipeline = (await gitlab.listMrPipelines(iid)).find((p) => p.sha === red);
  if (pipeline?.status !== "failed") {
    return handover(
      `!${iid}'s pipeline on ${short(red)} is ${pipeline?.status ?? "not there"}, not failed: there is nothing to fix; re-run /hitl:merge-stack.`,
    );
  }
  const again = async (message) => ({
    kind: "red",
    message,
    iid,
    sha: red,
    worktree: dir,
    attempt: attempts + 1,
    jobs: await failedJobs(gitlab, pipeline.id),
  });
  const present = presentCopies(dir);
  if (present.length > 0) {
    return again(
      `files copied in for the local checks are still in ${dir}: ${present.join(", ")}. Run unborrow, then run fixed again.`,
    );
  }
  const top = headOf(dir, "HEAD");
  const count = contains(dir, red, top)
    ? Number(git(dir, ["rev-list", "--count", `${red}..${top}`]).stdout.trim())
    : 0;
  if (count !== 1) {
    return again(
      `fixed needs exactly one new commit on top of ${short(red)} in ${dir}; found ${count}. Commit the fix there, then run fixed again.`,
    );
  }
  const subject = git(dir, ["log", "-1", "--format=%s", top]).stdout.trim();
  if (!FIX_SUBJECT.test(subject)) {
    return again(
      `the fix commit's subject is "${subject}"; it must read fix(merge-stack): <what broke> — <what changed>. Amend its message (git commit --amend -m), then run fixed again.`,
    );
  }
  const copied = copiedPaths(dir);
  const carried = git(dir, ["diff", "--name-only", "--no-renames", red, top])
    .stdout.split("\n")
    .filter((path) => copied.includes(path));
  if (carried.length > 0) {
    return again(
      `the fix commit carries ${carried.join(", ")}, copied in from the operator's checkout for the local checks; those must never be pushed. Take them out of the commit (git rm --cached, then amend), then run fixed again.`,
    );
  }

  const refused = pushWithLease(dir, branch, red, top);
  if (refused?.kind === "lease") {
    return handover(
      `someone pushed to ${branch} during the run; nothing was overwritten. Re-run once it is settled.`,
    );
  }
  if (refused) {
    return handover(
      `GitLab declined the push to ${branch}: ${refused.detail}. That branch was not changed; lift the refusal (a push rule or hook), then re-run /hitl:merge-stack.`,
    );
  }
  const n = attempts + 1;
  const at = new Date(now()).toISOString();
  record.attempts[key] = n;
  record.fixes.push({ iid: fixIid(iid, umbrellaIid), sha: top, summary });
  record.pushed[branch] = top;
  record.pushedAt[branch] = at;
  // The fix is now part of the branch's own change: a later restack of it is checked against it.
  const snap = branch === feature ? record.baseline.feature : record.baseline.slices[branch];
  if (snap?.fork && contains(dir, snap.fork, top)) {
    snap.fingerprint = fingerprint(dir, snap.fork, top);
    snap.patchIds = perCommitPatchIds(dir, snap.fork, top);
  }
  const u = branch === feature ? record.umbrella : null;
  if (u) {
    // A head the run fixed, not the one it rebased: its own pipeline gates it.
    Object.assign(u, { F: top, rebased: false, preWipeGreen: false, created: null, seenAt: at });
    if (u.fingerprint !== null && u.B) u.fingerprint = fingerprint(dir, u.B, top);
  }
  const body = `merge-stack fix ${n}/${MAX_FIXES}: ${summary} (${short(top)})`;
  record.writes.push({ kind: "note", iid, branch, detail: body, at });
  await saveRecord(gitlab, umbrellaIid, loaded.noteId, record, renderProof(stack, record));
  await gitlab.createNote(iid, body);
  return {
    kind: "wait",
    message: `Pushed fix ${n}/${MAX_FIXES} on !${iid} (${short(top)}); waiting for its pipeline.`,
    iid,
    sha: top,
  };
}
