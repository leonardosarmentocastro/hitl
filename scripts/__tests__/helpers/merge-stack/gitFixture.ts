// scripts/__tests__/helpers/merge-stack/gitFixture.ts — local git repos for the merge-stack
// tests: a bare `origin` and a clone of it, under one temp directory that `cleanup` removes. No
// test ever talks to a real remote.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const IDENTITY = {
  GIT_AUTHOR_NAME: "Merge Stack Test",
  GIT_AUTHOR_EMAIL: "merge-stack@example.com",
  GIT_COMMITTER_NAME: "Merge Stack Test",
  GIT_COMMITTER_EMAIL: "merge-stack@example.com",
};

export function sh(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...IDENTITY },
  }).trim();
}

/** Twenty numbered lines: room to edit lines next to each other. */
export const LINES = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
export const withLine = (n: number, text: string, lines = LINES) =>
  `${lines.map((l, i) => (i === n - 1 ? text : l)).join("\n")}\n`;

export type Origin = { root: string; bare: string; work: string; cleanup: () => void };

/**
 * A bare origin with one commit on `main` (`a.txt`, twenty lines) and a clone of it in `work`,
 * with an identity configured for commits.
 */
export function makeOrigin(): Origin {
  const root = mkdtempSync(join(tmpdir(), "merge-stack-fixture-"));
  const bare = join(root, "origin.git");
  const work = join(root, "work");
  execFileSync("git", ["init", "--quiet", "--bare", "-b", "main", bare]);
  execFileSync("git", ["clone", "--quiet", bare, work], { stdio: ["ignore", "pipe", "pipe"] });
  sh(work, ["config", "user.name", IDENTITY.GIT_AUTHOR_NAME]);
  sh(work, ["config", "user.email", IDENTITY.GIT_AUTHOR_EMAIL]);
  sh(work, ["config", "commit.gpgsign", "false"]);
  sh(work, ["symbolic-ref", "HEAD", "refs/heads/main"]);
  writeFileSync(join(work, "a.txt"), withLine(1, LINES[0]));
  sh(work, ["add", "-A"]);
  sh(work, ["commit", "--quiet", "-m", "initial"]);
  sh(work, ["push", "--quiet", "origin", "main"]);
  return { root, bare, work, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/**
 * Commit `files` on `branch` and push it, the way an operator would: on top of origin's current
 * head of the branch, else the local branch, else a new branch from the current HEAD. A `null`
 * content deletes the file.
 * @returns the new commit's SHA
 */
export function commit(
  work: string,
  branch: string,
  files: Record<string, string | null>,
  msg: string,
): string {
  sh(work, ["fetch", "--quiet", "--prune", "origin"]);
  const onOrigin = sh(work, ["branch", "-r", "--list", `origin/${branch}`]);
  const local = sh(work, ["branch", "--list", branch]);
  sh(
    work,
    onOrigin !== ""
      ? ["checkout", "--quiet", "-B", branch, `origin/${branch}`]
      : local !== ""
        ? ["checkout", "--quiet", branch]
        : ["checkout", "--quiet", "-b", branch],
  );
  for (const [path, content] of Object.entries(files)) {
    const full = join(work, path);
    if (content === null) {
      rmSync(full, { force: true });
    } else {
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
  }
  sh(work, ["add", "-A"]);
  sh(work, ["commit", "--quiet", "--allow-empty", "-m", msg]);
  sh(work, ["push", "--quiet", "origin", `${branch}:refs/heads/${branch}`]);
  return sh(work, ["rev-parse", "HEAD"]);
}

/** Create (or reset) `branch` at `from`, check it out and force-push it. */
export function branchFrom(work: string, branch: string, from: string): string {
  sh(work, ["checkout", "--quiet", "-B", branch, from]);
  sh(work, ["push", "--quiet", "--force", "origin", `${branch}:refs/heads/${branch}`]);
  return sh(work, ["rev-parse", "HEAD"]);
}
