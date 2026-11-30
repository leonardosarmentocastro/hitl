// scripts/__tests__/merge-stack/git.test.ts — the git helpers, on real temporary repositories.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  contains,
  fingerprint,
  forkPoint,
  perCommitPatchIds,
  treeOf,
} from "../../../runtime/merge-stack/git.mjs";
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

describe("merge-stack git", () => {
  it("fingerprint survives a clean rebase next to new main work", () => {
    const fork = head("main");
    sh(work, ["checkout", "--quiet", "-b", "s", "main"]);
    commit(work, "s", { "a.txt": withLine(10, "slice ten") }, "slice");
    const before = fingerprint(work, fork, "s");

    // One unchanged line apart: inside a plain diff's context, outside -U0's.
    commit(work, "main", { "a.txt": withLine(8, "main eight") }, "main");
    sh(work, ["checkout", "--quiet", "s"]);
    sh(work, ["rebase", "--quiet", "--onto", "main", fork]);

    const after = fingerprint(work, forkPoint(work, "s", "main"), "s");
    expect(before).not.toBe("");
    expect(after).toBe(before);
  });

  it("fingerprint ignores a base edit next to the change", () => {
    const fork = head("main");
    sh(work, ["checkout", "--quiet", "-b", "s", "main"]);
    commit(work, "s", { "a.txt": withLine(5, "slice five") }, "slice");
    const before = fingerprint(work, fork, "s");

    // Two lines above, plus a line added at the top: inside a plain diff's context, and every
    // line number of the slice's hunk moves.
    const lines = ["line 0", ...LINES.map((l, i) => (i === 2 ? "main three" : l))];
    commit(work, "main", { "a.txt": `${lines.join("\n")}\n` }, "main");
    sh(work, ["checkout", "--quiet", "s"]);
    sh(work, ["rebase", "--quiet", "--onto", "main", fork]);

    expect(fingerprint(work, forkPoint(work, "s", "main"), "s")).toBe(before);
  });

  it("fingerprint changes when a hunk is lost", () => {
    const fork = head("main");
    sh(work, ["checkout", "--quiet", "-b", "s", "main"]);
    const first = commit(work, "s", { "a.txt": withLine(3, "three") }, "one");
    const lines = LINES.map((l, i) => (i === 2 ? "three" : l));
    commit(work, "s", { "a.txt": withLine(15, "fifteen", lines) }, "two");
    const before = fingerprint(work, fork, "s");

    // Rebasing from the wrong base (`first` instead of `fork`) drops `one`.
    sh(work, ["rebase", "--quiet", "--onto", fork, first]);
    expect(fingerprint(work, fork, "s")).not.toBe(before);
  });

  it("fingerprint of an empty diff is empty", () => {
    expect(fingerprint(work, "main", "main")).toBe("");
  });

  it("perCommitPatchIds lists one id per commit, oldest first", () => {
    const fork = head("main");
    sh(work, ["checkout", "--quiet", "-b", "s", "main"]);
    const one = commit(work, "s", { "b.txt": "b\n" }, "one");
    const two = commit(work, "s", { "c.txt": "c\n" }, "two");
    const idOf = (sha: string) => fingerprint(work, `${sha}^`, sha);

    const ids = perCommitPatchIds(work, fork, two);

    expect(ids).toEqual([idOf(one), idOf(two)]);
    expect(ids[0]).not.toBe(ids[1]);
    expect(perCommitPatchIds(work, fork, fork)).toEqual([]);
  });

  it("forkPoint finds where a child left an older parent", () => {
    sh(work, ["checkout", "--quiet", "-b", "parent", "main"]);
    const old = commit(work, "parent", { "p.txt": "p\n" }, "parent");
    sh(work, ["checkout", "--quiet", "-b", "child", "parent"]);
    commit(work, "child", { "c.txt": "c\n" }, "child");
    const late = commit(work, "parent", { "p2.txt": "fix\n" }, "late fix");

    expect(late).not.toBe(old);
    expect(forkPoint(work, "child", "parent")).toBe(old);
  });

  it("contains follows ancestry", () => {
    const base = head("main");
    const tip = commit(work, "main", { "b.txt": "b\n" }, "b");
    expect(contains(work, base, tip)).toBe(true);
    expect(contains(work, tip, base)).toBe(false);
  });

  it("treeOf names a commit's tree", () => {
    expect(treeOf(work, "main")).toBe(head("main^{tree}"));
  });
});
