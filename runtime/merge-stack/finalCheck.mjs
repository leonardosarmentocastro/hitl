// /hitl:merge-stack — the final check: did everything the feature branch held reach the base?
//
// `F` is the feature head that was merged, `B` the base head it was based on, `M` the umbrella's
// merge commit on the base (its first parent is the base before the merge). The base holding
// exactly F's tree is done. Otherwise, if the change M brought in is the feature branch's change
// (the same zero-context fingerprint), other commits landed on the base in the window: done, with
// those commits as the explanation. Anything else lost work: failed, naming the files.

import { fingerprint, git, treeOf } from "./git.mjs";

/** The blob at `ref:path`, or null when the path is absent there. */
function blobAt(dir, ref, path) {
  const res = git(dir, ["rev-parse", "--verify", "--quiet", `${ref}:${path}`], {
    allowFail: true,
  });
  return res.code === 0 ? res.stdout.trim() : null;
}

/**
 * @param {string} dir
 * @param {{ F: string; B: string; M: string }} commits
 * @returns {{ outcome: "done" | "done-with-explanation" | "failed"; landed: string[];
 *   differing: string[] }} `landed`: `<sha> <subject>` of each commit that reached the base in
 *   the window, newest first.
 */
export function finalCheck(dir, { F, B, M }) {
  const landed = git(dir, ["log", "--format=%H %s", `${B}..${M}^1`])
    .stdout.split("\n")
    .filter(Boolean);

  if (treeOf(dir, M) === treeOf(dir, F)) return { outcome: "done", landed, differing: [] };

  const differing = git(dir, ["diff", "--name-only", "--no-renames", B, F])
    .stdout.split("\n")
    .filter(Boolean)
    .filter((path) => blobAt(dir, M, path) !== blobAt(dir, F, path));
  const outcome =
    fingerprint(dir, `${M}^1`, M) === fingerprint(dir, B, F) ? "done-with-explanation" : "failed";
  return { outcome, landed, differing };
}
