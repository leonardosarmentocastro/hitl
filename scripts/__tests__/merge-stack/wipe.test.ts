// scripts/__tests__/merge-stack/wipe.test.ts — the wipe MR, once every slice is merged: its one
// commit carried onto the feature branch, checked to delete only the transient docs, retargeted,
// marked ready and merged, over a real git origin and the in-process fake GitLab.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  closeWorktree,
  git,
  openWorktree,
  worktreeName,
} from "../../../runtime/merge-stack/git.mjs";
import { next } from "../../../runtime/merge-stack/next.mjs";
import { readStack } from "../../../runtime/merge-stack/preflight.mjs";
import { renderProof } from "../../../runtime/merge-stack/proof.mjs";
import { loadRecord, saveRecord } from "../../../runtime/merge-stack/runRecord.mjs";
import { wipeStep } from "../../../runtime/merge-stack/wipe.mjs";
import { type FakeClient, type FakeWorld, fakeClient } from "../helpers/merge-stack/fakeClient";
import { type Origin, branchFrom, commit, makeOrigin, sh } from "../helpers/merge-stack/gitFixture";
import {
  DOCS,
  FEATURE,
  type Heads,
  S3,
  WIPE,
  WIPE_MESSAGE,
  buildStack,
  buildWipe,
  moveMain,
  originHead,
} from "../helpers/merge-stack/stackRepo";
import { threeSliceMrs, wipeMr } from "../helpers/merge-stack/threeSliceStack";

let origin: Origin;
let work: string;
let heads: Heads;
let world: FakeWorld;
let gitlab: FakeClient;
type Step = any;

beforeEach(() => {
  origin = makeOrigin();
  work = origin.work;
  heads = buildStack(work, { docs: true });
  world = { mrs: [...threeSliceMrs(), wipeMr()], bare: origin.bare };
  gitlab = fakeClient(world);
  gitlab.setPipeline(11, heads.s1, "success");
  gitlab.setPipeline(12, heads.s2, "success");
  gitlab.setPipeline(13, heads.s3, "success");
});

afterEach(() => {
  const dirs = git(work, ["worktree", "list", "--porcelain"])
    .stdout.split("\n")
    .filter((l) => l.startsWith("worktree ") && l.includes("merge-stack-"))
    .map((l) => l.slice("worktree ".length));
  for (const d of dirs) closeWorktree(work, d);
  origin.cleanup();
});

const ctx = { repoRoot: "", umbrellaIid: 10, webBase: "https://gitlab.example/g/r" };
const SLICES = [11, 12, 13];

/** Call `next` until no slice is left to wait on, turning each waited slice pipeline green. */
async function slicesMerged(): Promise<Step> {
  for (let i = 0; i < 10; i++) {
    const step = await next({ ...ctx, gitlab, repoRoot: work, sleep: async () => {} });
    if (step.kind !== "wait" || !SLICES.includes(step.iid)) return step;
    gitlab.setPipeline(step.iid, step.sha, "success");
  }
  throw new Error("still waiting after 10 calls");
}

/** The stack, the run's worktree and its record, as `next` hands them to the wipe stage. */
async function stage() {
  const stack = await readStack(gitlab, 10);
  const dir = openWorktree(work, worktreeName(work, 10));
  const loaded = await loadRecord(gitlab, 10);
  const record = loaded?.data;
  let noteId = loaded?.noteId ?? null;
  const save = async () => {
    noteId = await saveRecord(gitlab, 10, noteId, record, renderProof(stack, record));
  };
  const run = () => wipeStep({ gitlab, dir, save, sleep: async () => {} }, stack, record);
  return { stack, dir, record, run };
}

const wipe = () => world.mrs.find((m) => m.iid === 14);
const callsOn = (method: string, iid: number) =>
  gitlab.calls.filter((c) => c.method === method && c.args[0] === iid);
const files = (ref: string) => sh(work, ["ls-tree", "-r", "--name-only", ref]).split("\n");

describe("wipeStep", () => {
  it("carries the one wipe commit onto a restacked feature branch", async () => {
    const built = buildWipe(work);
    moveMain(work);
    await slicesMerged();
    const preWipe = originHead(work, FEATURE);
    expect(sh(work, ["rev-parse", `${built}^`]), "built on slice 3's head before the restack").toBe(
      heads.s3,
    );
    const { record, run } = await stage();

    const step = await run();

    expect(step).toEqual({ kind: "merged" });
    expect(wipe()?.state).toBe("merged");
    const carried = sh(origin.bare, ["rev-parse", "refs/merge-requests/14/head"]);
    expect(carried).not.toBe(built);
    expect(sh(work, ["rev-parse", `${carried}^`])).toBe(preWipe);
    expect(sh(work, ["log", "-1", "--format=%s", carried])).toBe(WIPE_MESSAGE);
    expect(record.preWipe).toBe(preWipe);
    const diff = sh(work, ["diff", "--name-status", "--no-renames", preWipe, carried]);
    expect(diff.split("\n").sort()).toEqual(DOCS.map((d) => `D\t${d}`).sort());
    const after = files(originHead(work, FEATURE));
    expect(after.filter((f) => f.startsWith("docs/superpowers/"))).toEqual([]);
    expect(after).toContain("c.txt");
    expect(record.merges.at(-1)).toMatchObject({ iid: 14, head: carried, ok: true });
  });

  it("hands over when the carried commit touches a file outside docs/superpowers/", async () => {
    const built = buildWipe(work, { "c.txt": null });
    await slicesMerged();
    const { run } = await stage();

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!14");
    expect(step.message).toContain("c.txt");
    expect(step.message).toContain("outside docs/superpowers/");
    expect(wipe()?.state).toBe("opened");
    expect(originHead(work, WIPE)).toBe(built);
    expect(callsOn("merge", 14)).toEqual([]);
  });

  it("hands over when a docs file is left", async () => {
    const built = buildWipe(work);
    commit(work, S3, { "docs/superpowers/plans/late.md": "late\n" }, "slice 3: a late plan");
    await slicesMerged();
    const { run } = await stage();

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!14");
    expect(step.message).toContain("docs/superpowers/plans/late.md");
    expect(wipe()?.state).toBe("opened");
    expect(originHead(work, WIPE)).toBe(built);
    expect(callsOn("merge", 14)).toEqual([]);
  });

  it("hands over naming a commit added to the wipe branch by hand", async () => {
    branchFrom(work, WIPE, `origin/${S3}`);
    commit(work, WIPE, { [DOCS[0]]: null }, WIPE_MESSAGE);
    const extra = commit(work, WIPE, { [DOCS[1]]: null }, "by hand");
    await slicesMerged();
    const { run } = await stage();

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!14");
    expect(step.message).toContain("2 commits");
    expect(step.message).toContain("added to it by hand");
    expect(step.message).not.toContain("changed after the wipe was built");
    expect(originHead(work, WIPE)).toBe(extra);
    expect(callsOn("merge", 14)).toEqual([]);
  });

  it("marks the wipe ready and records it", async () => {
    buildWipe(work);
    await slicesMerged();
    const { record, run } = await stage();

    expect((await run()).kind).toBe("merged");

    expect(wipe()).toMatchObject({ draft: false, title: WIPE_MESSAGE, target_branch: FEATURE });
    expect(callsOn("markReady", 14)).toHaveLength(1);
    const writes = record.writes.filter((w: { iid?: number }) => w.iid === 14);
    expect(writes.map((w: { kind: string }) => w.kind)).toEqual(["retarget", "undraft"]);
    expect((await loadRecord(gitlab, 10))?.data.writes).toEqual(record.writes);
  });

  it("skips an already merged wipe", async () => {
    buildWipe(work);
    await slicesMerged();
    wipe()!.state = "merged";
    const { record, run } = await stage();
    const before = gitlab.calls.length;
    const saved = JSON.stringify(record);

    expect(await run()).toEqual({ kind: "merged" });

    expect(gitlab.calls.slice(before)).toEqual([]);
    expect(JSON.stringify(record)).toBe(saved);
  });

  for (const pipeline of ["skipped", null])
    it(`a wipe with ${pipeline ? "a skipped" : "an absent"} pipeline merges without a wait step`, async () => {
      const built = buildWipe(work);
      if (pipeline) gitlab.setPipeline(14, built, pipeline);
      await slicesMerged();
      const { run } = await stage();

      expect(await run()).toEqual({ kind: "merged" });

      expect(wipe()?.state).toBe("merged");
      expect(callsOn("listMrPipelines", 14)).toEqual([]);
    });
});
