// scripts/__tests__/merge-stack/mergeSlice.test.ts — merging one slice into the feature branch,
// GitLab's refusals around it, and retargeting the next MR.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeWorktree, openWorktree, worktreeName } from "../../../runtime/merge-stack/git.mjs";
import { mergeSlice, retargetNext } from "../../../runtime/merge-stack/mergeSlice.mjs";
import { type FakeClient, type FakeWorld, fakeClient } from "../helpers/merge-stack/fakeClient";
import { type Origin, makeOrigin } from "../helpers/merge-stack/gitFixture";
import { FEATURE, type Heads, S1, S2, buildStack } from "../helpers/merge-stack/stackRepo";
import { threeSliceMrs } from "../helpers/merge-stack/threeSliceStack";

let origin: Origin;
let work: string;
let heads: Heads;
let world: FakeWorld;
let gitlab: FakeClient;
let dir: string;
let sleeps: number[];

const NOW = Date.parse("2026-11-29T10:00:00Z");

function setup(extra: Partial<FakeWorld> = {}) {
  world = { mrs: threeSliceMrs(), bare: origin.bare, ...extra };
  gitlab = fakeClient(world);
}

beforeEach(() => {
  origin = makeOrigin();
  work = origin.work;
  heads = buildStack(work);
  setup();
  dir = openWorktree(work, worktreeName(work, 10));
  sleeps = [];
});

afterEach(() => {
  closeWorktree(work, dir);
  origin.cleanup();
});

const ctx = () => ({
  gitlab,
  dir,
  feature: FEATURE,
  sleep: async (ms: number) => {
    sleeps.push(ms);
  },
  now: () => NOW,
});
const stateOf = async (iid: number) => (await gitlab.getMr(iid)).state;
const merges = () => gitlab.calls.filter((c) => c.method === "merge");

describe("mergeSlice", () => {
  it("merges with sha and squash", async () => {
    const res = await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });

    expect(res).toMatchObject({ kind: "merged", ok: true });
    expect(merges().map((c) => c.args)).toEqual([[11, { sha: heads.s1, squash: true }]]);
    expect(res.commit).toBe(world.mrs.find((m) => m.iid === 11)?.squash_commit_sha);
    expect(await stateOf(11)).toBe("merged");
  });

  it("waits out GitLab's mergeability check", async () => {
    gitlab.mergeStatus(11, "checking", 3);

    const res = await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });

    expect([res.kind, res.ok]).toEqual(["merged", true]);
    expect(sleeps).toHaveLength(3);
    expect(merges()).toHaveLength(1);
  });

  it("retries a 405 while mergeable, then merges", async () => {
    gitlab.scriptMerge(11, [
      { status: 405, message: "405 Method Not Allowed" },
      { status: 405, message: "405 Method Not Allowed" },
    ]);

    const res = await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });

    expect([res.kind, res.ok]).toEqual(["merged", true]);
    expect(merges()).toHaveLength(3);
    expect(sleeps).toEqual([20_000, 20_000]);
    expect(await stateOf(11)).toBe("merged");
  });

  it("hands over after 3 refusals with GitLab's message", async () => {
    // Three retries, each refused: the first answer and three more.
    const refusal = { status: 422, message: "Branch cannot be merged" };
    gitlab.scriptMerge(11, [refusal, refusal, refusal, refusal, refusal]);

    const res = await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });

    expect(res.kind).toBe("refused");
    expect(res.message).toContain("!11");
    expect(res.message).toContain("422");
    expect(res.message).toContain("Branch cannot be merged");
    expect(merges()).toHaveLength(4);
    expect(sleeps).toEqual([20_000, 20_000, 20_000]);
    expect(await stateOf(11)).toBe("opened");
  });

  it("cannot_be_merged is not retried", async () => {
    const mr = world.mrs.find((m) => m.iid === 11);
    if (mr) mr.merge_status = "cannot_be_merged";
    gitlab.scriptMerge(11, [{ status: 406, message: "Branch cannot be merged" }]);

    const res = await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });

    expect(res.kind).toBe("refused");
    expect(res.message).toContain("cannot_be_merged");
    expect(merges()).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("quotes a refusal for a moved branch at once", async () => {
    const res = await mergeSlice(ctx(), { iid: 11, sha: heads.feature });

    expect(res.kind).toBe("refused");
    expect(res.message).toContain("!11");
    expect(res.message).toContain("409");
    expect(merges()).toHaveLength(1);
    expect(await stateOf(11)).toBe("opened");
  });

  it("waits for GitLab to see the pushed head", async () => {
    gitlab.lagSha(11, heads.feature, 3);

    const res = await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });

    expect([res.kind, res.ok]).toEqual(["merged", true]);
    expect(sleeps).toHaveLength(3);
  });

  it("refuses when GitLab never sees the pushed head", async () => {
    gitlab.lagSha(11, heads.feature, Number.POSITIVE_INFINITY);

    const res = await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });

    expect(res.kind).toBe("refused");
    expect(res.message).toContain("409");
    expect(sleeps.reduce((a, b) => a + b, 0)).toBe(2 * 60 * 1000);
    expect(await stateOf(11)).toBe("opened");
  });

  it("a merge that loses a change fails the tree check", async () => {
    gitlab.dropOnMerge(11, "s1.txt");

    const res = await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });

    expect([res.kind, res.ok]).toEqual(["merged", false]);
  });
});

describe("retargetNext", () => {
  it("retargets the next MR when GitLab kept the old target and records it", async () => {
    await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });
    const record = { writes: [] as unknown[] };
    const next = { iid: 12, source: S2, target: S1 };

    expect(await retargetNext(ctx(), next, FEATURE, record)).toBe(true);

    expect(gitlab.calls.filter((c) => c.method === "retarget").map((c) => c.args)).toEqual([
      [12, FEATURE],
    ]);
    expect(world.mrs.find((m) => m.iid === 12)?.target_branch).toBe(FEATURE);
    expect(record.writes).toEqual([
      {
        kind: "retarget",
        iid: 12,
        branch: S2,
        detail: `${S1} → ${FEATURE}`,
        at: "2026-11-29T10:00:00.000Z",
      },
    ]);
  });

  it("does nothing when GitLab already retargeted", async () => {
    setup({ deleteSourceOnMerge: true });
    await mergeSlice(ctx(), { iid: 11, sha: heads.s1 });
    const record = { writes: [] as unknown[] };

    expect(await retargetNext(ctx(), { iid: 12, source: S2, target: S1 }, FEATURE, record)).toBe(
      false,
    );

    expect(gitlab.calls.filter((c) => c.method === "retarget")).toEqual([]);
    expect(record.writes).toEqual([]);
  });
});
