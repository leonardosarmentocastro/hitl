// scripts/__tests__/helpers/merge-stack/stackRepo.ts — the git side of the three-slice stack in
// threeSliceStack.ts: the feature branch `feat/x` (two commits) and slices `feat/x-slice-1`,
// `feat/x-slice-2` (two commits, `b.txt` then `b2.txt`) and `feat/x-slice-3`, each branched from
// the one below, pushed to a bare origin. Each branch touches its own file.
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { commit, sh } from "./gitFixture";

export const FEATURE = "feat/x";
export const S1 = "feat/x-slice-1";
export const S2 = "feat/x-slice-2";
export const S3 = "feat/x-slice-3";

/** The shape `readStack` returns, for code that only needs the chain. */
export const STACK = {
  umbrella: { iid: 10, source: FEATURE, target: "main" },
  slices: [
    { slice: 1, iid: 11, source: S1, target: FEATURE, state: "opened" },
    { slice: 2, iid: 12, source: S2, target: S1, state: "opened" },
    { slice: 3, iid: 13, source: S3, target: S2, state: "opened" },
  ],
  merged: 0,
};

export type Heads = { feature: string; s1: string; s2first: string; s2: string; s3: string };

/** Each branch's head, plus `s2first`. */
export function buildStack(work: string): Heads {
  sh(work, ["checkout", "--quiet", "main"]);
  commit(work, FEATURE, { "f.txt": "f1\n" }, "feature: one");
  const feature = commit(work, FEATURE, { "f.txt": "f1\nf2\n" }, "feature: two");
  const s1 = commit(work, S1, { "s1.txt": "s1\n" }, "slice 1");
  const s2first = commit(work, S2, { "b.txt": "b1\n" }, "slice 2: one");
  const s2 = commit(work, S2, { "b2.txt": "b2\n" }, "slice 2: two");
  const s3 = commit(work, S3, { "c.txt": "c\n" }, "slice 3");
  return { feature, s1, s2first, s2, s3 };
}

/** One unrelated commit on `main`. */
export const moveMain = (work: string) =>
  commit(work, "main", { "m.txt": "main moved\n" }, "main: unrelated");

export const originHead = (work: string, branch: string) => {
  sh(work, ["fetch", "--quiet", "--prune", "origin"]);
  return sh(work, ["rev-parse", `origin/${branch}`]);
};

/** A pre-receive hook in the bare origin that declines every push, printing `message`. */
export function declinePushes(bare: string, message: string) {
  const hook = join(bare, "hooks", "pre-receive");
  writeFileSync(hook, `#!/bin/sh\necho ${JSON.stringify(message)} >&2\nexit 1\n`);
  chmodSync(hook, 0o755);
}
