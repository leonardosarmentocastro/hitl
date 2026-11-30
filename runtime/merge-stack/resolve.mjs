// /hitl:merge-stack — `continue`: finish a rebase that `next` left stopped on a conflict, once
// Claude has resolved its files in the worktree. Ported from the original `resolve.mjs`.
//
// Conflicts are left for resolving in three places only (`next.mjs`, `umbrella.mjs`). Each stop's
// resolution is committed as the replayed commit (its message and author kept), so the resolved
// commit is known: it is the one commit allowed to differ from its baseline patch-id, and the
// record keeps its old and new patch-id and its diff. Every other replayed commit must keep its
// patch-id. The result is pushed with lease against the head the rebase started from, listed in
// the run record and noted on its MR; a restacked branch's baseline becomes its resolved change,
// so a later restack of it is checked against that. Then the run resumes as `next` does.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  fingerprint,
  git,
  headOf,
  openWorktree,
  perCommitPatchIds,
  rebaseState,
  unmergedFiles,
  worktreeName,
  worktreePath,
} from "./git.mjs";
import { copiedPaths, presentCopies } from "./borrow.mjs";
import { next } from "./next.mjs";
import { readStack } from "./preflight.mjs";
import { renderProof } from "./proof.mjs";
import { conflictStep, pushWithLease, stagedOutside } from "./restack.mjs";
import { loadRecord, saveRecord } from "./runRecord.mjs";
import { featureResolved } from "./umbrella.mjs";

/**
 * `<<<<<<<` or `>>>>>>>` opening a line. A line of seven `=` alone (an rST underline) is not a
 * marker: inside a marker block, the block's own `<<<<<<<` or `>>>>>>>` is found too.
 */
const MARKERS = /^(?:<{7}|>{7})(?: |$)/m;

const hasMarkers = (dir, file) => {
  const path = join(dir, file);
  return existsSync(path) && MARKERS.test(readFileSync(path, "utf8"));
};

const short = (sha) => sha.slice(0, 8);

const handover = (message) => ({ kind: "handover", message: `Hand over: ${message}` });

/** Why `continue` has no rebase of this run to finish. */
function mismatch(ongoing, state, dir) {
  if (!ongoing) return "the run record has no rebase in progress";
  const found = state
    ? `the one there replays ${short(state.from)} onto ${short(state.onto)}`
    : "none is stopped there";
  return `the rebase in ${dir} no longer matches the run record, which expects ${ongoing.branch} replayed from ${short(ongoing.from)} onto ${short(ongoing.onto)}; ${found}`;
}

/** `git status` entries in `dir`, as `{ xy, path }`; a rename's source path is skipped. */
function statusEntries(dir, paths = []) {
  const args = ["status", "--porcelain", "-z", "--untracked-files=all"];
  const entries = git(dir, paths.length ? [...args, "--", ...paths] : args).stdout.split("\0");
  const out = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.length < 4) continue;
    // A rename or copy is followed by its source path, as its own entry.
    if (/[RC]/.test(entry.slice(0, 2))) i++;
    out.push({ xy: entry.slice(0, 2), path: entry.slice(3) });
  }
  return out;
}

/**
 * Paths other than `files` edited in the worktree (or new there), or staged differently from
 * the stop (`staged`, as `stagedOutside` recorded it): what the index held there is the rebase's
 * own, the commit being replayed. A record without `staged` checks the worktree only.
 */
function strayEdits(dir, files, staged) {
  const edited = statusEntries(dir)
    .filter(({ xy, path }) => xy[1] !== " " && !files.includes(path))
    .map(({ path }) => path);
  if (!staged) return edited;
  const now = stagedOutside(dir, files);
  const changed = [...new Set([...Object.keys(staged), ...Object.keys(now)])].filter(
    (path) => staged[path] !== now[path],
  );
  return [...new Set([...edited, ...changed])].sort();
}

/** The note a resolution posts on its MR. */
export const resolutionNote = ({ files, note }) =>
  `merge-stack resolved a conflict in ${files.join(", ")}: ${note}`;

/** The commits after `fork` up to `head` whose patch-id is in `ids`, as `<short> <subject>`. */
function named(dir, fork, head, ids) {
  const shas = git(dir, ["rev-list", "--reverse", "--no-merges", `${fork}..${head}`])
    .stdout.split("\n")
    .filter(Boolean);
  return shas
    .filter((sha) => ids.includes(fingerprint(dir, `${sha}^`, sha)))
    .map((sha) => `${short(sha)} ${git(dir, ["log", "-1", "--format=%s", sha]).stdout.trim()}`);
}

/**
 * The replayed commits that changed or went missing, other than the resolved ones: a hand-over
 * message, or null when only the resolved commits differ from the patch-ids recorded.
 */
function unresolvedChange(dir, ongoing, head, done) {
  const now = perCommitPatchIds(dir, ongoing.onto, head);
  const was = ongoing.patchIds ?? [];
  const gained = now.filter((id) => !was.includes(id) && !done.some((r) => r.newPatchId === id));
  const lost = was.filter((id) => !now.includes(id) && !done.some((r) => r.oldPatchId === id));
  if (gained.length === 0 && lost.length === 0) return { ids: now, message: null };
  const changed = named(dir, ongoing.onto, head, gained);
  const missing = named(dir, ongoing.upstream, ongoing.from, lost);
  const parts = [];
  if (changed.length > 0) parts.push(`its commit ${changed.join(", ")} came out different`);
  if (missing.length > 0) parts.push(`it no longer holds ${missing.join(", ")}`);
  if (parts.length === 0) parts.push("a commit's change came out different");
  return {
    ids: now,
    message: `after resolving the restack of ${ongoing.branch} onto ${ongoing.ontoName}, ${parts.join(", and ")}, and that is not the resolved one. Nothing was pushed: inspect ${ongoing.branch} by hand, then re-run /hitl:merge-stack.`,
  };
}

/**
 * @param {{ gitlab: object; repoRoot: string; umbrellaIid: number; webBase?: string;
 *   now?: () => number; sleep?: (ms: number) => Promise<void> }} ctx
 * @param {{ note: string }} resolution how the conflict was resolved
 * @returns {Promise<object>} a step, as `next` returns
 */
export async function continueRebase(ctx, { note }) {
  const { gitlab, repoRoot, umbrellaIid, now = Date.now } = ctx;
  const loaded = await loadRecord(gitlab, umbrellaIid);
  const ongoing = loaded?.data.rebaseInProgress ?? null;
  const name = worktreeName(repoRoot, umbrellaIid);
  const state = ongoing ? rebaseState(worktreePath(name)) : null;
  const same = state !== null && state.onto === ongoing.onto && state.from === ongoing.from;
  if (!same) {
    // Nothing of this run's to continue: `next` aborts whatever rebase is in the worktree and
    // restarts that restack; its step says why.
    const step = await next(ctx);
    return {
      ...step,
      message: `The resolution was discarded: ${mismatch(ongoing, state, worktreePath(name))}. Ran next instead: ${step.message}`,
    };
  }

  const stack = await readStack(gitlab, umbrellaIid);
  const record = loaded.data;
  record.resolved ??= [];
  record.pushedAt ??= {};
  let noteId = loaded.noteId;
  const save = async () => {
    noteId = await saveRecord(gitlab, umbrellaIid, noteId, record, renderProof(stack, record));
  };
  const dir = openWorktree(repoRoot, name, { keepRebase: true });
  const { branch, files, iid } = ongoing;

  const present = presentCopies(dir);
  if (present.length > 0) {
    return conflictStep(
      ongoing,
      dir,
      `files copied in for the local checks are still in ${dir}: ${present.join(", ")}. Run unborrow, then run continue.`,
    );
  }
  const copied = copiedPaths(dir);
  const staged = git(dir, ["diff", "--cached", "--name-only", "--no-renames"]).stdout.split("\n");
  const carried = [...new Set([...files, ...staged])].filter((path) => copied.includes(path));
  if (carried.length > 0) {
    return conflictStep(
      ongoing,
      dir,
      `the resolution carries ${carried.join(", ")}, copied in from the operator's checkout for the local checks; those must never be pushed. Unstage them (git rm --cached), then run continue.`,
    );
  }

  const marked = files.filter((f) => hasMarkers(dir, f));
  if (marked.length > 0) {
    return conflictStep(
      ongoing,
      dir,
      `conflict markers remain in ${marked.join(", ")}. Resolve them in ${dir}, then run continue.`,
    );
  }

  const stray = strayEdits(dir, files, ongoing.staged);
  if (stray.length > 0) {
    return conflictStep(
      ongoing,
      dir,
      `continue stages only the conflicted files, and these other files changed too: ${stray.join(", ")}. Undo those edits in ${dir}, then run continue.`,
    );
  }

  // The resolution, committed as the replayed commit: its message and author kept.
  const replayed = headOf(dir, "REBASE_HEAD");
  const oldPatchId = fingerprint(dir, `${replayed}^`, replayed);
  // Only the conflicted files with something left to stage from the worktree: one resolved by
  // `git rm` is staged already (git lists it as `D ` when the replayed commit deleted it, or not
  // at all when the base did), and naming it to `git add` fails (the deleted-file bug of the
  // original). Every unmerged status has a worktree side.
  const listed = statusEntries(dir, files)
    .filter(({ xy }) => xy[1] !== " ")
    .map(({ path }) => path);
  if (listed.length > 0) git(dir, ["add", "-A", "--", ...listed]);
  let commit = null;
  if (git(dir, ["diff", "--cached", "--quiet"], { allowFail: true }).code !== 0) {
    git(dir, ["-c", "core.editor=true", "commit", "--quiet", "--no-verify", "-C", replayed]);
    commit = headOf(dir, "HEAD");
  }
  const resolution = {
    branch,
    commit,
    oldPatchId,
    newPatchId: commit ? fingerprint(dir, `${commit}^`, commit) : "",
    files,
    note,
    diff: commit
      ? git(dir, ["diff", "--no-color", "--no-renames", `${commit}^`, commit, "--", ...files])
          .stdout
      : "",
  };
  // Resolutions are listed and noted only once the whole rebase is pushed.
  const done = [...(ongoing.pending ?? []), resolution];
  const res = git(dir, ["-c", "core.editor=true", "rebase", "--continue"], { allowFail: true });
  if (res.code !== 0) {
    const again = unmergedFiles(dir);
    if (again.length === 0) {
      throw new Error(`git rebase --continue failed: ${res.stderr.trim()}`);
    }
    const staged = stagedOutside(dir, again);
    record.rebaseInProgress = { ...ongoing, files: again, pending: done, staged };
    await save();
    return conflictStep(
      { ...ongoing, files: again },
      dir,
      `the restack of ${branch} conflicts again, in ${again.join(", ")}. Resolve them in ${dir}, then run continue.`,
    );
  }

  const head = headOf(dir, "HEAD");
  const checked = unresolvedChange(dir, ongoing, head, done);
  if (checked.message) {
    record.rebaseInProgress = null;
    await save();
    return handover(checked.message);
  }
  const refused = pushWithLease(dir, branch, ongoing.from, head);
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
  const at = new Date(now()).toISOString();
  record.pushed[branch] = head;
  record.pushedAt[branch] = at;
  const fp = fingerprint(dir, ongoing.onto, head);
  if (ongoing.place === "umbrella") {
    featureResolved(record, head, ongoing.onto, fp, now);
  } else {
    const snap =
      branch === stack.umbrella.source ? record.baseline.feature : record.baseline.slices[branch];
    if (snap) Object.assign(snap, { fork: ongoing.onto, fingerprint: fp, patchIds: checked.ids });
  }
  record.resolved.push(...done);
  const bodies = done.map(resolutionNote);
  for (const body of bodies) {
    record.writes.push({ kind: "note", iid, branch, detail: body, at });
  }
  record.rebaseInProgress = null;
  await save();
  for (const body of bodies) await gitlab.createNote(iid, body);
  return next(ctx);
}
