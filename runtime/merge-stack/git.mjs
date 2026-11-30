// /hitl:merge-stack — the git the script runs, all synchronous, in its own throwaway worktree.
//
// A fingerprint is a branch's own change, independent of where it sits: `git patch-id --stable`
// over a zero-context diff. Zero context, because a plain diff carries the lines around each
// change, so a clean rebase next to new base work would read as lost work; patch-id ignores line
// numbers. `perCommitPatchIds` is the same, one id per commit, so a dropped commit can be named.
// Both diff with the same pinned settings (no rename detection, the default algorithm), so a
// fingerprint and a commit's patch-id agree with each other and never depend on local git config.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * @param {string} dir
 * @param {string[]} args
 * @param {{ allowFail?: boolean; input?: string }} [options]
 * @returns {{ code: number; stdout: string; stderr: string }}
 */
export function git(dir, args, { allowFail = false, input } = {}) {
  const res = spawnSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    input,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  const out = { code: res.status ?? 1, stdout: res.stdout, stderr: res.stderr };
  if (out.code !== 0 && !allowFail) {
    const detail = out.stderr.trim().split("\n")[0];
    throw new Error(`git ${args.join(" ")} failed: ${detail}`);
  }
  return out;
}

/** The diff options every fingerprint and patch-id uses. */
const DIFF = ["-U0", "--no-color", "--no-renames", "--diff-algorithm=myers"];

const line = (dir, args) => git(dir, args).stdout.trim();

export const treeOf = (dir, ref) => line(dir, ["rev-parse", `${ref}^{tree}`]);

export const headOf = (dir, ref) => line(dir, ["rev-parse", `${ref}^{commit}`]);

export const forkPoint = (dir, head, parentHead) => line(dir, ["merge-base", head, parentHead]);

/** `paths`, when given, limits the diff to those pathspecs. */
export function fingerprint(dir, from, to, paths = []) {
  const diff = git(dir, [
    "diff",
    ...DIFF,
    from,
    to,
    ...(paths.length ? ["--", ...paths] : []),
  ]).stdout;
  if (diff === "") return "";
  const id = git(dir, ["patch-id", "--stable"], { input: diff }).stdout;
  return id.trim().split(/\s+/)[0] ?? "";
}

/**
 * The patch-id of each commit after `fork` up to `head`, oldest first, from zero-context diffs.
 * A commit with no diff (an empty or merge commit) has no id and is not listed.
 * @returns {string[]}
 */
export function perCommitPatchIds(dir, fork, head) {
  const log = git(dir, [
    "log",
    "--reverse",
    "--no-merges",
    "-p",
    ...DIFF,
    "--format=commit %H",
    `${fork}..${head}`,
  ]).stdout;
  if (log.trim() === "") return [];
  const out = git(dir, ["patch-id", "--stable"], { input: log }).stdout;
  return out
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split(/\s+/)[0]);
}

/**
 * Fetch `ref` from origin unless `sha` is already a local commit: a merged slice's head is
 * reachable only from its `refs/merge-requests/<iid>/head` once its branch is deleted.
 */
export function ensureCommit(dir, sha, ref) {
  const have = git(dir, ["cat-file", "-e", `${sha}^{commit}`], { allowFail: true });
  if (have.code !== 0) git(dir, ["fetch", "--quiet", "origin", ref]);
}

export const contains = (dir, ancestor, ref) =>
  git(dir, ["merge-base", "--is-ancestor", ancestor, ref], { allowFail: true }).code === 0;

/** One worktree per operator repository and umbrella. */
export const worktreeName = (repoRoot, umbrellaIid) =>
  `${umbrellaIid}-${createHash("sha1").update(repoRoot).digest("hex").slice(0, 8)}`;

/** Where the worktree called `name` lives: under the OS temp directory. */
export const worktreePath = (name) => join(tmpdir(), `merge-stack-${name}`);

/**
 * The rebase stopped in `dir`, as `{ onto, from }` (the commit it replays onto and the head it
 * started from), or null when none is in progress.
 */
export function rebaseState(dir) {
  if (!existsSync(join(dir, ".git"))) return null;
  const path = git(dir, ["rev-parse", "--git-path", "rebase-merge"]).stdout;
  const state = resolve(dir, path.trim());
  if (!existsSync(state)) return null;
  const read = (file) => readFileSync(join(state, file), "utf8").trim();
  return { onto: read("onto"), from: read("orig-head") };
}

/** The paths git still lists as unmerged in `dir`. */
export const unmergedFiles = (dir) =>
  git(dir, ["diff", "--name-only", "--diff-filter=U"]).stdout.split("\n").filter(Boolean);

/**
 * A detached worktree of `repoRoot` under the OS temp directory, reused if it is already there,
 * freshly fetched. A rebase left in progress in it is aborted, unless `keepRebase`.
 * @param {{ keepRebase?: boolean }} [options]
 * @returns {string} its path
 */
export function openWorktree(repoRoot, name, { keepRebase = false } = {}) {
  const dir = worktreePath(name);
  git(repoRoot, ["worktree", "prune"]);
  if (existsSync(join(dir, ".git"))) {
    if (!keepRebase) git(dir, ["rebase", "--abort"], { allowFail: true });
  } else {
    git(repoRoot, ["worktree", "add", "--force", "--detach", dir]);
  }
  git(dir, ["fetch", "--quiet", "--prune", "origin"]);
  return dir;
}

export function closeWorktree(repoRoot, dir) {
  git(repoRoot, ["worktree", "remove", "--force", dir], { allowFail: true });
  git(repoRoot, ["worktree", "prune"]);
}
