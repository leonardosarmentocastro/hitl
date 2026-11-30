// scripts/__tests__/merge-stack/finalCheck.test.ts — did everything the feature branch held reach
// the base? Over real git repositories: done, done with an explanation, or failed.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { finalCheck } from "../../../runtime/merge-stack/finalCheck.mjs";
import {
  LINES,
  type Origin,
  commit,
  makeOrigin,
  sh,
  withLine,
} from "../helpers/merge-stack/gitFixture";

let origin: Origin;
let work: string;

beforeEach(() => {
  origin = makeOrigin();
  work = origin.work;
});

afterEach(() => origin.cleanup());

const head = (ref: string) => sh(work, ["rev-parse", ref]);

/** The umbrella's merge commit: `git merge --no-ff` of `branch` into main. */
function mergeIntoMain(branch: string) {
  sh(work, ["checkout", "--quiet", "main"]);
  sh(work, ["merge", "--quiet", "--no-ff", "-m", `Merge ${branch}`, branch]);
  return head("HEAD");
}

/** A feature branch from main's head, changing `files`. */
function feature(files: Record<string, string>) {
  sh(work, ["checkout", "--quiet", "-B", "feat/x", "main"]);
  return commit(work, "feat/x", files, "feature");
}

describe("finalCheck", () => {
  it("done when nobody else merged", () => {
    const B = head("main");
    const F = feature({ "f.txt": "f\n" });
    const M = mergeIntoMain("feat/x");

    expect(finalCheck(work, { F, B, M })).toEqual({ outcome: "done", landed: [], differing: [] });
  });

  it("explained when main got an unrelated commit", () => {
    const B = head("main");
    const F = feature({ "f.txt": "f\n" });
    const other = commit(work, "main", { "c.txt": "c\n" }, "main: other");
    const M = mergeIntoMain("feat/x");

    const res = finalCheck(work, { F, B, M });

    expect(res.outcome).toBe("done-with-explanation");
    expect(res.landed).toEqual([`${other} main: other`]);
  });

  it("explained when another commit touched the same file elsewhere", () => {
    const B = head("main");
    const F = feature({ "a.txt": withLine(20, "feature twenty") });
    sh(work, ["checkout", "--quiet", "main"]);
    const other = commit(work, "main", { "a.txt": withLine(1, "main one", LINES) }, "main: one");
    const M = mergeIntoMain("feat/x");

    const res = finalCheck(work, { F, B, M });

    expect(res.outcome).toBe("done-with-explanation");
    expect(res.landed).toEqual([`${other} main: one`]);
  });

  it("failed when part of the feature branch is missing from main", () => {
    const B = head("main");
    sh(work, ["checkout", "--quiet", "-B", "partial", "main"]);
    commit(work, "partial", { "x.txt": "x\n" }, "only x");
    const F = feature({ "x.txt": "x\n", "y.txt": "y\n" });
    const M = mergeIntoMain("partial");

    const res = finalCheck(work, { F, B, M });

    expect(res).toEqual({ outcome: "failed", landed: [], differing: ["y.txt"] });
  });
});
