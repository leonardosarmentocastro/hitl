// scripts/__tests__/merge-stack/borrow.test.ts — the repair worktree's copied setup files: what
// `borrow` copies and links from the operator's checkout, and that `fixed`, `continue` and `next`
// never let one be pushed.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { borrow, copiedPaths, unborrow } from "../../../runtime/merge-stack/borrow.mjs";
import { recordFix } from "../../../runtime/merge-stack/fixes.mjs";
import {
  closeWorktree,
  git,
  headOf,
  openWorktree,
  worktreeName,
} from "../../../runtime/merge-stack/git.mjs";
import { next } from "../../../runtime/merge-stack/next.mjs";
import { continueRebase } from "../../../runtime/merge-stack/resolve.mjs";
import { loadRecord } from "../../../runtime/merge-stack/runRecord.mjs";
import { type FakeClient, type FakeWorld, fakeClient } from "../helpers/merge-stack/fakeClient";
import { type Origin, commit, makeOrigin, sh, withLine } from "../helpers/merge-stack/gitFixture";
import { type Heads, S1, buildStack, originHead } from "../helpers/merge-stack/stackRepo";
import { threeSliceMrs } from "../helpers/merge-stack/threeSliceStack";

let origin: Origin;
let work: string;
let heads: Heads;
let world: FakeWorld;
let gitlab: FakeClient;
type Step = any;
let ctx: Record<string, unknown>;

/** The operator's checkout: ignored setup files, as a devcontainer or an install leaves them. */
function setupFiles() {
  // info/exclude is shared by every worktree of the repository, as a committed .gitignore is.
  writeFileSync(
    join(work, ".git", "info", "exclude"),
    ".env\n.env.*\nnode_modules/\nconfig/local.json\n",
  );
  writeFileSync(join(work, ".env"), "TOKEN=operator\n");
  writeFileSync(join(work, ".env.local"), "LOCAL=1\n");
  mkdirSync(join(work, "node_modules", "pkg"), { recursive: true });
  writeFileSync(join(work, "node_modules", "pkg", "index.js"), "module.exports = 1;\n");
  mkdirSync(join(work, "web", "node_modules"), { recursive: true });
  mkdirSync(join(work, "config"), { recursive: true });
  writeFileSync(join(work, "config", "local.json"), "{}\n");
}

beforeEach(() => {
  origin = makeOrigin();
  work = origin.work;
  heads = buildStack(work);
  setupFiles();
  world = { mrs: threeSliceMrs(), bare: origin.bare };
  gitlab = fakeClient(world);
  ctx = {
    gitlab,
    repoRoot: work,
    umbrellaIid: 10,
    webBase: "https://gitlab.example/g/r",
    sleep: async () => {},
  };
});

afterEach(() => {
  const dirs = git(work, ["worktree", "list", "--porcelain"])
    .stdout.split("\n")
    .filter((l) => l.startsWith("worktree ") && l.includes("merge-stack-"))
    .map((l) => l.slice("worktree ".length));
  for (const d of dirs) closeWorktree(work, d);
  origin.cleanup();
});

const run = (): Promise<Step> => next(ctx);
const worktree = () => openWorktree(work, worktreeName(work, 10));
const listFile = (dir: string) =>
  join(git(dir, ["rev-parse", "--absolute-git-dir"]).stdout.trim(), "merge-stack-copied");
const there = (dir: string, path: string) => {
  try {
    lstatSync(join(dir, path));
    return true;
  } catch {
    return false;
  }
};

describe("borrow", () => {
  it("copies .env and links node_modules, listing both", () => {
    const dir = worktree();
    writeFileSync(join(dir, ".env.local"), "the worktree's own\n");

    const paths = borrow(work, dir);

    expect(paths).toEqual([".env", "node_modules", "web/node_modules"]);
    expect(readFileSync(join(dir, ".env"), "utf8")).toBe("TOKEN=operator\n");
    expect(readFileSync(join(dir, ".env.local"), "utf8"), "never copied over").toBe(
      "the worktree's own\n",
    );
    expect(lstatSync(join(dir, "node_modules")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(dir, "node_modules"))).toBe(join(work, "node_modules"));
    expect(existsSync(join(dir, "node_modules", "pkg", "index.js"))).toBe(true);
    expect(there(dir, "config/local.json"), "not a setup file the doctrine copies").toBe(false);
    expect(readFileSync(listFile(dir), "utf8").split("\n").filter(Boolean)).toEqual(paths);
    expect(copiedPaths(dir)).toEqual(paths);
    expect(sh(dir, ["status", "--porcelain", "--ignored=no"])).not.toContain(".env");

    expect(unborrow(dir)).toEqual(paths);
    for (const path of paths) expect(there(dir, path), path).toBe(false);
    expect(there(work, "node_modules/pkg/index.js"), "the operator's own is kept").toBe(true);
    expect(copiedPaths(dir), "still listed, so a commit of one is still refused").toEqual(paths);
  });

  it("copies .env among more loose ignored files than one command line holds", () => {
    // About 2.4 MB of paths, over Linux's 2 MB limit on one command's arguments.
    writeFileSync(join(work, ".git", "info", "exclude"), ".env\n.env.*\nnode_modules/\n*.cache\n");
    mkdirSync(join(work, "cache"));
    for (let i = 0; i < 12000; i++) {
      writeFileSync(
        join(work, "cache", `${String(i).padStart(5, "0")}${"x".repeat(180)}.cache`),
        "",
      );
    }
    const dir = worktree();

    const paths = borrow(work, dir);

    expect(paths).toEqual([".env", ".env.local", "node_modules", "web/node_modules"]);
  });

  it("a .worktreeinclude decides what is copied", () => {
    writeFileSync(join(work, ".worktreeinclude"), "config/local.json\n");
    const dir = worktree();

    const paths = borrow(work, dir);

    expect(paths).toEqual(["config/local.json", "node_modules", "web/node_modules"]);
    expect(there(dir, ".env")).toBe(false);
    expect(readFileSync(join(dir, "config", "local.json"), "utf8")).toBe("{}\n");
  });
});

describe("the copied files are never pushed", () => {
  beforeEach(() => {
    gitlab.setPipeline(11, heads.s1, "failed");
  });

  /** A red step, setup files borrowed, a fix committed with `add` (default: the fix only). */
  async function borrowedFix(add: string[] = ["s1.txt"]) {
    const red = await run();
    expect(red.kind, red.message).toBe("red");
    borrow(work, red.worktree);
    writeFileSync(join(red.worktree, "s1.txt"), "repaired\n");
    sh(red.worktree, ["add", "-f", ...add]);
    sh(red.worktree, ["commit", "--quiet", "-m", "fix(merge-stack): s1 — repaired"]);
    return red;
  }

  it("fixed refuses while a copied path exists", async () => {
    const red = await borrowedFix();

    const step = await recordFix(ctx, { iid: 11, summary: "repaired" });

    expect(step.kind, step.message).toBe("red");
    expect(step.message).toContain(".env");
    expect(step.message).toContain("unborrow");
    expect(originHead(work, S1), "nothing pushed").toBe(heads.s1);
    expect((await loadRecord(gitlab, 10))?.data.attempts).toEqual({});

    unborrow(red.worktree);
    const pushed = await recordFix(ctx, { iid: 11, summary: "repaired" });
    expect(pushed.kind, pushed.message).toBe("wait");
    expect(originHead(work, S1)).toBe(headOf(red.worktree, "HEAD"));
  });

  it("fixed refuses a commit touching a copied path", async () => {
    // `git add -A` stages the node_modules link: a symlink is not the ignored folder.
    const red = await borrowedFix(["-A"]);
    expect(sh(red.worktree, ["show", "--name-only", "--format=", "HEAD"])).toContain(
      "node_modules",
    );
    unborrow(red.worktree);

    const step = await recordFix(ctx, { iid: 11, summary: "repaired" });

    expect(step.kind, step.message).toBe("red");
    expect(step.message).toContain("node_modules");
    expect(step.message).toContain("never be pushed");
    expect(originHead(work, S1), "nothing pushed").toBe(heads.s1);
  });

  it("continue refuses a resolution touching a copied path", async () => {
    const s1 = commit(work, S1, { "a.txt": withLine(5, "slice five") }, "s1: a");
    commit(work, "main", { "a.txt": withLine(5, "main five") }, "main: a");
    gitlab.setPipeline(11, s1, "success");
    const step = await run();
    expect(step.kind, step.message).toBe("conflict");
    borrow(work, step.worktree);
    writeFileSync(join(step.worktree, "a.txt"), withLine(5, "main five, slice five"));
    sh(step.worktree, ["add", "-f", ".env"]);

    const refused = await continueRebase(ctx, { note: "kept both" });

    expect(refused.kind, refused.message).toBe("conflict");
    expect(refused.message).toContain("unborrow");

    unborrow(step.worktree);
    const again = await continueRebase(ctx, { note: "kept both" });

    expect(again.kind, again.message).toBe("conflict");
    expect(again.message).toContain(".env");
    expect(again.message).toContain("never be pushed");
    expect(originHead(work, S1), "nothing pushed").toBe(s1);
  });

  it("next removes leftovers of a crashed run first", async () => {
    const red = await run();
    expect(red.kind).toBe("red");
    borrow(work, red.worktree);
    // The session dies here; the next one starts with `next`.
    gitlab.setPipeline(11, heads.s1, "running");
    let seen: string[] = [];
    gitlab.onCall("getMr", () => {
      seen = [".env", "node_modules"].filter((p) => there(red.worktree, p));
    });

    const step = await run();

    expect(step.kind, step.message).toBe("wait");
    expect(seen, "gone before the first request").toEqual([]);
    expect(there(red.worktree, ".env")).toBe(false);
    expect(there(red.worktree, "node_modules")).toBe(false);
  });
});
