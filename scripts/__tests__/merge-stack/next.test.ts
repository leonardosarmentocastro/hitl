// scripts/__tests__/merge-stack/next.test.ts — one step of a run, end to end over a real git
// origin and the in-process fake GitLab: restack, green, merge, tree check, retarget, resume.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeWorktree, git, treeOf, worktreeName } from "../../../runtime/merge-stack/git.mjs";
import { next } from "../../../runtime/merge-stack/next.mjs";
import { preflightStep, readStack } from "../../../runtime/merge-stack/preflight.mjs";
import { loadRecord } from "../../../runtime/merge-stack/runRecord.mjs";
import { type FakeClient, type FakeWorld, fakeClient } from "../helpers/merge-stack/fakeClient";
import {
  type Origin,
  branchFrom,
  commit,
  makeOrigin,
  sh,
  withLine,
} from "../helpers/merge-stack/gitFixture";
import {
  FEATURE,
  type Heads,
  S1,
  S2,
  S3,
  buildStack,
  declinePushes,
  moveMain,
  originHead,
} from "../helpers/merge-stack/stackRepo";
import { threeSliceMrs } from "../helpers/merge-stack/threeSliceStack";

let origin: Origin;
let work: string;
let heads: Heads;
let world: FakeWorld;
let gitlab: FakeClient;
type Step = any;
let ctx: Record<string, unknown>;

beforeEach(() => {
  origin = makeOrigin();
  work = origin.work;
  heads = buildStack(work);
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

const run = (over: Record<string, unknown> = {}): Promise<Step> => next({ ...ctx, ...over });

/** Each slice's first pipeline, on its original head: green unless `over` gives a status. */
function pipelines(over: Record<number, string | { status: string; createdAt: string }> = {}) {
  const sha: Record<number, string> = { 11: heads.s1, 12: heads.s2, 13: heads.s3 };
  for (const iid of [11, 12, 13]) {
    const o = over[iid] ?? "success";
    const { status, ...options } = typeof o === "string" ? { status: o } : o;
    gitlab.setPipeline(iid, sha[iid], status, options);
  }
}

const record = async () => (await loadRecord(gitlab, 10))?.data;
const mergedOrder = () =>
  world.mrs
    .filter((m) => m.state === "merged")
    .map((m) => m.iid)
    .sort((a, b) => mergeIndex(a) - mergeIndex(b));
const mergeIndex = (iid: number) =>
  gitlab.calls.findLastIndex((c) => c.method === "merge" && c.args[0] === iid);
const stateOf = (iid: number) => world.mrs.find((m) => m.iid === iid)?.state;
const targetOf = (iid: number) => world.mrs.find((m) => m.iid === iid)?.target_branch;
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const pushes = () => gitlab.calls.filter((c) => c.method === "merge");

/**
 * Call `next` until it stops waiting on a slice, turning each waited slice pipeline green. Once
 * every slice is merged, `next` waits on the umbrella's pipeline (!10): the umbrella stage's own
 * tests are in umbrella.test.ts.
 */
async function drive({ between = () => {} } = {}): Promise<Step> {
  for (let i = 0; i < 10; i++) {
    const step = await run();
    if (step.kind !== "wait" || step.iid === 10) return step;
    gitlab.setPipeline(step.iid, step.sha, "success");
    between();
  }
  throw new Error("still waiting after 10 calls");
}

/** Every slice is merged: the run moved on to the umbrella's pipeline. */
const expectSlicesDone = (step: Step) =>
  expect([step.kind, step.iid], step.message).toEqual(["wait", 10]);

/** `git ls-tree -r` of a commit, one entry per line. */
const listing = (ref: string) => sh(work, ["ls-tree", "-r", ref]).split("\n");

/** A second clone of origin, for pushes this repository never fetches. */
function otherClone() {
  const dir = join(origin.root, "other");
  sh(origin.root, ["clone", "--quiet", origin.bare, dir]);
  return dir;
}

describe("next", () => {
  it("merges a clean stack bottom up and retargets each next MR", async () => {
    pipelines();
    const main = moveMain(work);

    const step = await drive();

    expectSlicesDone(step);
    expect(step.message).toBe(
      `Waiting for the umbrella's pipeline on !10 (${originHead(work, FEATURE).slice(0, 8)}).`,
    );
    expect(mergedOrder()).toEqual([11, 12, 13]);
    expect(stateOf(10)).toBe("opened");
    const expected = [...listing(heads.s3), ...listing(main)]
      .filter((l, i, all) => all.indexOf(l) === i)
      .sort();
    expect(listing(originHead(work, FEATURE)).sort()).toEqual(expected);
    const data = await record();
    expect(data.merges.map((m: { iid: number; ok: boolean }) => [m.iid, m.ok])).toEqual([
      [11, true],
      [12, true],
      [13, true],
    ]);
    expect(typeof data.t0).toBe("string");
    // GitLab kept the merged branches as targets: the run moved each next MR itself.
    expect([targetOf(12), targetOf(13)]).toEqual([FEATURE, FEATURE]);
    expect(data.writes.map((w: { kind: string; iid: number }) => [w.kind, w.iid])).toEqual([
      ["retarget", 12],
      ["retarget", 13],
    ]);
    expect(data.facts).toMatchObject({ squashOption: "default_off" });
  });

  it("does not retarget when GitLab already did", async () => {
    world.deleteSourceOnMerge = true;
    pipelines();

    const step = await drive();

    expectSlicesDone(step);
    expect(gitlab.calls.filter((c) => c.method === "retarget")).toEqual([]);
    expect((await record()).writes).toEqual([]);
  });

  it("the record is created on the first next, not on preflight", async () => {
    pipelines({ 11: "running" });
    const stack = await readStack(gitlab, 10);
    expect(preflightStep(stack, "https://gitlab.example/g/r").kind).toBe("plan");
    expect(gitlab.calls.filter((c) => c.method === "createNote")).toEqual([]);

    await run();

    expect(gitlab.calls.filter((c) => c.method === "createNote")).toHaveLength(1);
    expect(await record()).not.toBeNull();
  });

  it("stops on a draft before it writes anything", async () => {
    world.mrs[2].draft = true;
    const step = await run();
    expect(step.kind).toBe("pause-drafts");
    expect(gitlab.calls.filter((c) => c.method === "createNote")).toEqual([]);
  });

  it("reuses a green result for an unchanged tree", async () => {
    pipelines();
    moveMain(work);
    const first = await run();
    expect([first.kind, first.iid]).toEqual(["wait", 11]);

    const restackedS2 = originHead(work, S2);
    gitlab.setPipeline(12, restackedS2, "success");
    gitlab.setPipeline(11, first.sha, "success");
    const step = await run();

    expect([step.kind, step.iid]).toEqual(["wait", 13]);
    const s2 = world.mrs.find((m) => m.iid === 12);
    expect(s2?.state).toBe("merged");
    expect(s2?.sha, "restacked onto the feature branch again").not.toBe(restackedS2);
    expect(treeOf(work, s2?.sha)).toBe(treeOf(work, restackedS2));
  });

  it("a pipeline running 61 minutes after it was created hands over", async () => {
    pipelines({ 11: { status: "running", createdAt: minutesAgo(61) } });

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!11");
    expect(step.message).toContain("60 minutes");
  });

  it("no pipeline 61 minutes after the push is a hand-over; 59 minutes waits", async () => {
    pipelines({ 12: "running" }); // on the old head: no green tree to reuse
    const first = await run();
    expect([first.kind, first.iid]).toEqual(["wait", 12]);

    const soon = await run({ now: () => Date.now() + 59 * 60_000 });
    expect(soon.kind).toBe("wait");
    const step = await run({ now: () => Date.now() + 61 * 60_000 });

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!12");
    expect(step.message).toContain(first.sha.slice(0, 8));
    expect(step.message).toMatch(/no pipeline/i);
  });

  it("no pipeline on a head the run never pushed: 59 minutes waits, 61 hands over", async () => {
    // The base did not move: nothing is restacked, so the run pushes nothing to !11.
    gitlab.setPipeline(12, heads.s2, "success");
    gitlab.setPipeline(13, heads.s3, "success");
    const first = await run();
    expect([first.kind, first.iid, first.sha]).toEqual(["wait", 11, heads.s1]);
    expect(gitlab.calls.filter((c) => c.method === "merge")).toEqual([]);

    const soon = await run({ now: () => Date.now() + 59 * 60_000 });
    expect(soon.kind).toBe("wait");
    const step = await run({ now: () => Date.now() + 61 * 60_000 });

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!11");
    expect(step.message).toContain(heads.s1.slice(0, 8));
    expect(step.message).toMatch(/no pipeline/i);
  });

  it("waits on a running pipeline", async () => {
    pipelines({ 12: "running" });
    const first = await run();
    expect([first.kind, first.iid]).toEqual(["wait", 12]);
    expect(first.sha, "restacked onto the feature branch").toBe(originHead(work, S2));
    gitlab.setPipeline(12, first.sha, "manual");

    const step = await run();

    expect([step.kind, step.iid, step.sha]).toEqual(["wait", 12, originHead(work, S2)]);
  });

  it("a red pipeline is a red step, for a fix", async () => {
    pipelines({ 12: "failed" });
    const first = await run();
    expect([first.kind, first.iid]).toEqual(["wait", 12]);
    gitlab.setPipeline(12, first.sha, "failed");

    const step = await run();

    expect([step.kind, step.iid, step.sha, step.attempt]).toEqual(["red", 12, first.sha, 1]);
    expect(step.message).toContain("!12");
    expect(step.message).toContain("failed");
    expect(stateOf(12)).toBe("opened");
  });

  for (const status of ["canceled", "skipped"])
    it(`a ${status} slice pipeline is a hand-over`, async () => {
      pipelines({ 11: status });

      const step = await run();

      expect(step.kind).toBe("handover");
      expect(step.message).toContain("!11");
      expect(step.message).toContain(status);
      expect(stateOf(11)).toBe("opened");
    });

  it("a conflict on restack is left for resolving, nothing pushed or merged", async () => {
    commit(work, S1, { "a.txt": withLine(5, "slice five") }, "slice 1: a");
    commit(work, "main", { "a.txt": withLine(5, "main five") }, "main: a");
    pipelines();
    const s1 = originHead(work, S1);

    const step = await run();

    expect(step.kind).toBe("conflict");
    expect(step.message).toContain(S1);
    expect(step.message).toContain("a.txt");
    expect(step.message).toContain("run continue");
    expect(originHead(work, S1)).toBe(s1);
    expect(pushes()).toEqual([]);
  });

  it("hands over on a merge refusal", async () => {
    pipelines();
    // Preflight saw !12 approved; it loses the approval once !11 merges.
    gitlab.onMerge(11, () => gitlab.setApproved(12, false));

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!12");
    expect(step.message).toContain("405");
    expect(stateOf(11)).toBe("merged");
    expect(stateOf(12)).toBe("opened");
  });

  it("a 405 right after the restack push, while mergeable, is retried and merged", async () => {
    pipelines();
    gitlab.scriptMerge(12, [{ status: 405, message: "Pipeline has not finished" }]);

    const step = await drive();

    expectSlicesDone(step);
    expect(mergedOrder()).toEqual([11, 12, 13]);
  });

  it("a crash after merge runs the tree check on resume", async () => {
    pipelines({ 11: "running" });
    expect((await run()).kind).toBe("wait");
    // The crash: !11 merged, the run never recorded its check nor retargeted !12.
    await gitlab.merge(11, { sha: heads.s1, squash: true });
    expect((await record()).merges).toEqual([]);

    const step = await run();

    // The check comes first; the slices above reuse their green trees and merge.
    expectSlicesDone(step);
    const merges = (await record()).merges;
    expect(merges[0]).toMatchObject({ iid: 11, ok: true, head: heads.s1 });
    expect(merges[0].commit).toBe(world.mrs.find((m) => m.iid === 11)?.squash_commit_sha);
    expect(merges.map((m: { iid: number; ok: boolean }) => [m.iid, m.ok])).toEqual([
      [11, true],
      [12, true],
      [13, true],
    ]);
    expect(targetOf(12)).toBe(FEATURE);
  });

  it("an operator fix on the bottom slice is re-baselined and listed", async () => {
    pipelines({ 11: "failed" });
    expect((await run()).kind).toBe("red");
    const fixed = commit(work, S1, { "s1.txt": "s1 fixed\n" }, "slice 1: fix");
    gitlab.setPipeline(11, fixed, "success");

    const step = await run();

    expect([step.kind, step.iid]).toEqual(["wait", 12]);
    expect(stateOf(11)).toBe("merged");
    const data = await record();
    expect(data.writes[0]).toMatchObject({ kind: "rebaseline", branch: S1 });
    expect(data.merges[0].ok).toBe(true);
  });

  it("an operator fix to a slice above a restacked one is re-baselined, not a fault", async () => {
    pipelines({ 12: "running" });
    const first = await run();
    // !11 merged; the run restacked slice 2 onto the feature branch. Slice 3 still sits on
    // slice 2's old head, and the operator fixes it there.
    expect([first.kind, first.iid]).toEqual(["wait", 12]);
    commit(work, S3, { "c2.txt": "c2\n" }, "slice 3: fix");
    gitlab.setPipeline(12, first.sha, "success");

    const step = await drive();

    expectSlicesDone(step);
    expect(mergedOrder()).toEqual([11, 12, 13]);
    const files = listing(originHead(work, FEATURE)).map((l) => l.split("\t")[1]);
    expect(files).toEqual(expect.arrayContaining(["b.txt", "b2.txt", "c.txt", "c2.txt"]));
    const writes = (await record()).writes;
    expect(writes.find((w: { kind: string }) => w.kind === "rebaseline")).toMatchObject({
      branch: S3,
    });
  });

  it("an operator push that drops a commit is a hand-over naming it", async () => {
    pipelines({ 11: "running" });
    expect((await run()).kind).toBe("wait");
    branchFrom(work, S2, heads.s2first);

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain(S2);
    expect(step.message).toContain("slice 2: two");
    expect(step.message).toContain("--accept-drop");
    expect(step.dropped).toEqual({
      branch: S2,
      commits: [{ sha: heads.s2, subject: "slice 2: two" }],
    });
  });

  it("--accept-drop reaches reconcile", async () => {
    pipelines({ 11: "running" });
    expect((await run()).kind).toBe("wait");
    // The operator rebuilds slice 2 on slice 1 as one commit, without b2.txt.
    branchFrom(work, S2, heads.s1);
    commit(work, S2, { "b.txt": "b1\n" }, "slice 2, reworked");
    expect((await run()).kind).toBe("handover");

    const step = await run({ acceptDrop: true });

    expect([step.kind, step.iid]).toEqual(["wait", 11]);
    const writes = (await record()).writes;
    const accepted = writes.find((w: { kind: string }) => w.kind === "accept-drop");
    expect(accepted).toMatchObject({ branch: S2 });
    expect(accepted.detail).toContain("slice 2: two");
  });

  it("a changed branch off its parent is handed over", async () => {
    pipelines({ 11: "running" });
    expect((await run()).kind).toBe("wait");
    branchFrom(work, S2, "main");
    commit(work, S2, { "b.txt": "elsewhere\n" }, "slice 2, rebuilt on main");

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain(S2);
    expect(stateOf(11)).toBe("opened");
  });

  it("a slice that lands with different contents hands over", async () => {
    pipelines();
    gitlab.dropOnMerge(12, "b.txt");

    const step = await drive();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!12");
    expect(step.message).toContain("different contents");
    expect((await record()).merges.map((m: { iid: number; ok: boolean }) => [m.iid, m.ok])).toEqual(
      [
        [11, true],
        [12, false],
      ],
    );
    expect(stateOf(13)).toBe("opened");
  });

  it("a failed tree check holds until the operator restores the feature branch", async () => {
    pipelines();
    gitlab.dropOnMerge(12, "b.txt");
    expect((await drive()).kind).toBe("handover");

    const again = await drive();

    expect(again.kind).toBe("handover");
    expect(again.message).toContain("!12 landed with different contents");
    expect(again.message).toContain("Restore feat/x");
    expect(stateOf(13)).toBe("opened");

    commit(work, FEATURE, { "b.txt": "b1\n" }, "feature: restore b.txt");
    const step = await drive();

    expectSlicesDone(step);
    expect(mergedOrder()).toEqual([11, 12, 13]);
    expect(
      (await record()).merges.map((m: { iid: number; ok: boolean; restored?: boolean }) => [
        m.iid,
        m.ok,
        Boolean(m.restored),
      ]),
    ).toEqual([
      [11, true, false],
      [12, true, true],
      [13, true, false],
    ]);
  });

  it("fetches a merged slice's head that this clone never had", async () => {
    pipelines();
    // !11 gained a commit from elsewhere and was merged before this run.
    const fixed = commit(otherClone(), S1, { "s1b.txt": "s1b\n" }, "s1: more");
    await gitlab.merge(11, { sha: fixed, squash: true });
    expect(git(work, ["cat-file", "-e", fixed], { allowFail: true }).code).not.toBe(0);

    const step = await drive();

    expectSlicesDone(step);
    expect(mergedOrder()).toEqual([11, 12, 13]);
  });

  it("a slice merged before the run is not replayed into the slice above it", async () => {
    // Slice 1's two commits change one line; it was merged by hand before the first run.
    commit(work, S1, { "s1.txt": "s1 edited\n" }, "slice 1: edit");
    sh(work, ["fetch", "--quiet", "origin"]);
    sh(work, ["checkout", "--quiet", "-B", S2, `origin/${S1}`]);
    sh(work, ["cherry-pick", heads.s2first, heads.s2]);
    sh(work, ["push", "--quiet", "--force", "origin", `${S2}:refs/heads/${S2}`]);
    branchFrom(work, S3, originHead(work, S2));
    commit(work, S3, { "c.txt": "c\n" }, "slice 3");
    await gitlab.merge(11, { sha: originHead(work, S1), squash: true });

    const first = await run();
    expect([first.kind, first.iid], first.message).toEqual(["wait", 12]);
    gitlab.setPipeline(12, first.sha, "failed");
    expect((await run()).kind).toBe("red");
    const fixed = commit(work, S2, { "b3.txt": "b3\n" }, "slice 2: fix");
    gitlab.setPipeline(12, fixed, "success");

    const step = await drive();

    expectSlicesDone(step);
    expect(mergedOrder()).toEqual([11, 12, 13]);
    const kinds = (await record()).writes.map((w: { kind: string }) => w.kind);
    expect(kinds).not.toContain("accept-drop");
  });

  it("an operator fix above a slice merged before the run names no dropped commit", async () => {
    await gitlab.merge(11, { sha: heads.s1, squash: true });
    const first = await run();
    expect([first.kind, first.iid], first.message).toEqual(["wait", 12]);
    gitlab.setPipeline(12, first.sha, "failed");
    expect((await run()).kind).toBe("red");
    const fixed = commit(work, S2, { "b3.txt": "b3\n" }, "slice 2: fix");
    gitlab.setPipeline(12, fixed, "success");

    const step = await drive();

    expectSlicesDone(step);
    expect((await record()).writes.map((w: { kind: string }) => w.kind)).not.toContain(
      "accept-drop",
    );
  });

  it("a push during the restack is a lease hand-over", async () => {
    pipelines();
    await gitlab.merge(11, { sha: heads.s1, squash: true });
    // Someone pushes to !12's branch after `next` has fetched it.
    let theirs = "";
    gitlab.onCall("listMrPipelines", () => {
      theirs = commit(otherClone(), S2, { "b3.txt": "b3\n" }, "theirs");
    });

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain(`someone pushed to ${S2}`);
    expect(originHead(work, S2), "their push was kept").toBe(theirs);
    expect(stateOf(12)).toBe("opened");
  });

  it("a push the remote declines is a hand-over naming the refusal", async () => {
    pipelines();
    moveMain(work);
    declinePushes(origin.bare, "GL-HOOK-ERR: push rule: commit message must match");

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain(FEATURE);
    expect(step.message).toContain("push rule: commit message must match");
    expect(step.message).not.toContain("someone pushed");
  });

  it("the base moving after the first merge restacks nothing mid-stack", async () => {
    pipelines({ 12: "running" });
    expect((await run()).iid).toBe(12);
    const featureBefore = originHead(work, FEATURE);
    const main = moveMain(work);

    const step = await drive();

    expectSlicesDone(step);
    const top = world.mrs.find((m) => m.iid === 13)?.squash_commit_sha as string;
    sh(work, ["fetch", "--quiet", "origin"]);
    expect(
      git(work, ["merge-base", "--is-ancestor", main, top], { allowFail: true }).code,
    ).not.toBe(0);
    expect(git(work, ["merge-base", "--is-ancestor", featureBefore, top]).code).toBe(0);
    // The umbrella stage (step 4) is what brings the moved base in.
    expect(git(work, ["merge-base", "--is-ancestor", main, originHead(work, FEATURE)]).code).toBe(
      0,
    );
  });

  it("the run record is the only state", async () => {
    pipelines();
    moveMain(work);
    const dir = () =>
      git(work, ["worktree", "list", "--porcelain"])
        .stdout.split("\n")
        .find((l) => l.includes(`merge-stack-${worktreeName(work, 10)}`))
        ?.slice("worktree ".length);

    const step = await drive({
      between: () => rmSync(dir() as string, { recursive: true, force: true }),
    });

    expectSlicesDone(step);
    expect(mergedOrder()).toEqual([11, 12, 13]);
  });

  it("restacks a slice onto the feature branch from the head it sits on", async () => {
    // Slice 2's last commit edits the line its first commit added: replaying that first commit
    // onto a feature branch that holds slice 2's squash conflicts.
    heads.s2 = commit(work, S2, { "b.txt": "b1 edited\n" }, "slice 2: edit");
    branchFrom(work, S3, heads.s2);
    heads.s3 = commit(work, S3, { "c.txt": "c\n" }, "slice 3");
    pipelines();
    moveMain(work);

    const step = await drive();

    expectSlicesDone(step);
    expect(mergedOrder()).toEqual([11, 12, 13]);
  });
});
