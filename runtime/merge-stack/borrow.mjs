// /hitl:merge-stack — the repair worktree's copied setup files. A fix or a resolution is checked
// with the project's gates in the throwaway worktree, which has none of the git-ignored files the
// operator's checkout has (an `.env`, `node_modules`). `borrow` copies the ones the doctrine's
// worktree procedure copies (the patterns in `.worktreeinclude`, else `.env` and `.env.*`; only
// git-ignored files, never one inside an ignored folder, never over a file the worktree has) and
// symlinks each `node_modules` folder at the same path. Every path it creates is listed in
// `<worktree git dir>/merge-stack-copied`, inside the git dir so it is never tracked; the list is
// kept after `unborrow` removes them, so a commit that carries one is still refused.

import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";

import { git } from "./git.mjs";

const LIST = "merge-stack-copied";

const listFile = (dir) => join(git(dir, ["rev-parse", "--absolute-git-dir"]).stdout.trim(), LIST);

const there = (path) => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

const nul = (out) => out.split("\0").filter(Boolean);

/** Bytes of paths per git call: well under Linux's 2 MB limit on one command's arguments. */
const BATCH_BYTES = 128 * 1024;

/** `paths` in runs short enough for one command line, as `xargs` splits them. */
function batches(paths) {
  const out = [];
  let run = [];
  let size = 0;
  for (const path of paths) {
    const bytes = Buffer.byteLength(path) + 1;
    if (run.length > 0 && size + bytes > BATCH_BYTES) {
      out.push(run);
      run = [];
      size = 0;
    }
    run.push(path);
    size += bytes;
  }
  if (run.length > 0) out.push(run);
  return out;
}

/** The paths `borrow` created in `dir` (listed, whether or not they are still there). */
export function copiedPaths(dir) {
  const file = listFile(dir);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean);
}

/** The listed paths that are in `dir` now. */
export const presentCopies = (dir) => copiedPaths(dir).filter((p) => there(join(dir, p)));

/**
 * Copy the operator's ignored setup files into `dir` and link its `node_modules` folders.
 * @returns {string[]} the paths created, sorted
 */
export function borrow(repoRoot, dir) {
  const ignored = nul(
    git(repoRoot, ["ls-files", "-z", "-o", "-i", "--exclude-standard", "--directory"]).stdout,
  );
  const files = ignored.filter((p) => !p.endsWith("/"));
  const folders = ignored
    .filter((p) => p.endsWith("/") && basename(p.slice(0, -1)) === "node_modules")
    .map((p) => p.slice(0, -1));
  const include = existsSync(join(repoRoot, ".worktreeinclude"))
    ? ["-X", ".worktreeinclude"]
    : ["-x", ".env", "-x", ".env.*"];
  const chosen = batches(files).flatMap((batch) =>
    nul(
      git(repoRoot, [
        "--literal-pathspecs",
        "ls-files",
        "-z",
        "-o",
        "-i",
        ...include,
        "--",
        ...batch,
      ]).stdout,
    ),
  );

  const made = [];
  for (const path of chosen) {
    const target = join(dir, path);
    if (there(target)) continue;
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(repoRoot, path), target);
    made.push(path);
  }
  for (const path of folders) {
    const target = join(dir, path);
    if (there(target) || !statSync(join(repoRoot, path)).isDirectory()) continue;
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(join(repoRoot, path), target);
    made.push(path);
  }
  made.sort();
  const listed = [...new Set([...copiedPaths(dir), ...made])].sort();
  writeFileSync(listFile(dir), listed.length ? `${listed.join("\n")}\n` : "");
  return made;
}

/**
 * Remove every listed path from `dir` (a link is removed, never what it points to).
 * @returns {string[]} the paths removed
 */
export function unborrow(dir) {
  const removed = [];
  for (const path of copiedPaths(dir)) {
    const target = join(dir, path);
    if (!there(target)) continue;
    // `rmSync` on a link removes the link itself.
    rmSync(target, { force: true, recursive: !lstatSync(target).isSymbolicLink() });
    removed.push(path);
  }
  return removed;
}
