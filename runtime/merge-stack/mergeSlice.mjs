// /hitl:merge-stack — merge one slice into the feature branch through GitLab, then check it
// landed intact: squash changes commits, not contents, so the feature branch's tree must equal
// the slice head's tree. And retarget the next MR: GitLab does not always do it after a merge.

import { git, treeOf } from "./git.mjs";

const POLL_MS = 2000;
const POLL_LIMIT_MS = 2 * 60 * 1000;
/** Refusals GitLab gives while a pipeline restarts after a push, though the MR reads mergeable. */
const RETRIED = new Set([405, 406, 422]);
const RETRIES = 3;
const RETRY_MS = 20_000;

/**
 * Values GitLab shows (in `merge_status` or `detailed_merge_status`) while it is still working
 * out whether an MR can merge; a merge sent meanwhile is refused.
 */
const CHECKING = new Set([
  "checking",
  "unchecked",
  "cannot_be_merged_recheck",
  "preparing",
  "approvals_syncing",
]);

/** The commit GitLab wrote on the target for a merged MR. */
export const commitOf = (mr) => mr.squash_commit_sha ?? mr.merge_commit_sha ?? null;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const checking = (mr) =>
  CHECKING.has(mr.merge_status ?? "") || CHECKING.has(mr.detailed_merge_status ?? "");

/**
 * After a push GitLab updates the MR's head a moment later, then checks its mergeability; a merge
 * sent before either has settled is refused. Wait for both, within `budget.left` ms.
 */
async function settled(gitlab, iid, sha, sleep, budget) {
  for (;;) {
    const mr = await gitlab.getMr(iid);
    if ((mr.sha === sha && !checking(mr)) || budget.left <= 0) return mr;
    await sleep(POLL_MS);
    budget.left -= POLL_MS;
  }
}

function messageOf(json) {
  const m = json?.message ?? json?.error;
  if (m === undefined || m === null) return "no message";
  return typeof m === "string" ? m : JSON.stringify(m);
}

/**
 * @param {{ gitlab: object; dir: string; feature: string; sleep?: (ms: number) => Promise<void> }} ctx
 * @param {{ iid: number; sha: string }} slice
 * @returns {Promise<{ kind: "merged"; commit: string | null; tree: string; ok: boolean }
 *   | { kind: "refused"; message: string }>}
 */
export async function mergeSlice(ctx, { iid, sha }) {
  const { gitlab, dir, feature, sleep = defaultSleep } = ctx;
  const budget = { left: POLL_LIMIT_MS };
  for (let retry = 0; ; retry++) {
    await settled(gitlab, iid, sha, sleep, budget);
    const { status, json } = await gitlab.merge(iid, { sha, squash: true });
    if (status >= 200 && status < 300) break;
    const mr = await gitlab.getMr(iid);
    const blocked = mr.merge_status === "cannot_be_merged";
    if (RETRIED.has(status) && !blocked && retry < RETRIES) {
      await sleep(RETRY_MS);
      continue;
    }
    return {
      kind: "refused",
      message:
        `GitLab refused to merge !${iid}: ${status} (${messageOf(json)}); ` +
        `merge_status: ${mr.merge_status ?? "unknown"}, ` +
        `detailed_merge_status: ${mr.detailed_merge_status ?? "unknown"}`,
    };
  }

  let mr;
  for (let waited = 0; ; waited += POLL_MS) {
    mr = await gitlab.getMr(iid);
    if (mr.state === "merged" || waited >= POLL_LIMIT_MS) break;
    await sleep(POLL_MS);
  }
  if (mr.state !== "merged") {
    return { kind: "refused", message: `!${iid} merge did not complete in 2 minutes` };
  }

  git(dir, ["fetch", "--quiet", "--prune", "origin"]);
  const tree = treeOf(dir, `origin/${feature}`);
  return { kind: "merged", commit: commitOf(mr), tree, ok: tree === treeOf(dir, sha) };
}

/**
 * Point the next MR at the feature branch when GitLab kept its old target (the merged slice's
 * branch), and record it as a `retarget` write. Reads the MR afresh: GitLab may have done it.
 * @param {{ gitlab: object; now?: () => number }} ctx
 * @param {{ iid: number; source: string }} nextMr
 * @returns {Promise<boolean>} whether it wrote
 */
export async function retargetNext(ctx, nextMr, feature, record) {
  const { gitlab, now = Date.now } = ctx;
  const current = await gitlab.getMr(nextMr.iid);
  if (current.target_branch === feature) return false;
  await gitlab.retarget(nextMr.iid, feature);
  record.writes.push({
    kind: "retarget",
    iid: nextMr.iid,
    branch: nextMr.source,
    detail: `${current.target_branch} → ${feature}`,
    at: new Date(now()).toISOString(),
  });
  return true;
}
