// scripts/__tests__/merge-stack/fixes.test.ts — red pipelines, up to three fixes per MR, and
// `fixed`, over a real git origin and the in-process fake GitLab. Ported from the original's
// fixes.test.mjs, with the skipped pipeline on a fix, the umbrella's fixes and the note write
// added.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_FIXES, recordFix } from "../../../runtime/merge-stack/fixes.mjs";
import { closeWorktree, git, headOf } from "../../../runtime/merge-stack/git.mjs";
import { next } from "../../../runtime/merge-stack/next.mjs";
import { renderProof } from "../../../runtime/merge-stack/proof.mjs";
import { loadRecord, newRecord } from "../../../runtime/merge-stack/runRecord.mjs";
import { type FakeClient, type FakeWorld, fakeClient } from "../helpers/merge-stack/fakeClient";
import { type Origin, makeOrigin, sh } from "../helpers/merge-stack/gitFixture";
import {
  FEATURE,
  type Heads,
  S1,
  S2,
  buildStack,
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
  gitlab.setPipeline(11, heads.s1, "failed");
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

const run = (): Promise<Step> => next(ctx);
const fixed = (iid: number, summary: string): Promise<Step> => recordFix(ctx, { iid, summary });
const record = async () => (await loadRecord(gitlab, 10))?.data;
const stateOf = (iid: number) => world.mrs.find((m) => m.iid === iid)?.state;
const notesOn = async (iid: number) => (await gitlab.listNotes(iid)).map((n) => n.body);

/** Commit a change to `file` in the red step's worktree, as Claude would. */
function commitFix(step: Step, text: string, file = "s1.txt") {
  writeFileSync(join(step.worktree, file), `${text}\n`);
  sh(step.worktree, ["add", "-A"]);
  sh(step.worktree, ["commit", "--quiet", "-m", `fix(merge-stack): ${text} — repaired`]);
  return headOf(step.worktree, "HEAD");
}

/** Fix !11 `n` times, each fix's pipeline red again; returns the fix shas. */
async function fixRedTimes(n: number) {
  const shas: string[] = [];
  for (let i = 1; i <= n; i++) {
    const red = await run();
    expect([red.kind, red.iid, red.attempt], red.message).toEqual(["red", 11, i]);
    const sha = commitFix(red, `attempt ${i}`);
    const waiting = await fixed(11, `try ${i}`);
    expect([waiting.kind, waiting.sha], waiting.message).toEqual(["wait", sha]);
    gitlab.setPipeline(11, sha, "failed");
    shas.push(sha);
  }
  return shas;
}

describe("a red pipeline", () => {
  it("returns the failing jobs and attempt 1", async () => {
    const step = await run();

    expect(step.kind, step.message).toBe("red");
    expect([step.iid, step.sha, step.attempt]).toEqual([11, heads.s1, 1]);
    expect(step.jobs.map((j: { name: string }) => j.name)).toEqual(["test"]);
    expect(typeof step.jobs[0].id).toBe("number");
    expect(step.message).toContain(`Fix 1/${MAX_FIXES}`);
    expect(headOf(step.worktree, "HEAD"), "checked out").toBe(heads.s1);
    expect(stateOf(11)).toBe("opened");
  });

  it("lists only the failed jobs that may not fail", async () => {
    const id = gitlab.setPipeline(11, heads.s1, "failed");
    gitlab.setJobs(id, [
      { id: 1, name: "lint", status: "failed", allow_failure: true },
      { id: 2, name: "unit", status: "failed", allow_failure: false },
      { id: 3, name: "build", status: "success", allow_failure: false },
    ]);

    const step = await run();

    expect(step.jobs).toEqual([{ id: 2, name: "unit" }]);
  });

  it("fixed pushes, posts merge-stack fix <n>/3 on the MR, records a note write and waits", async () => {
    const red = await run();
    const sha = commitFix(red, "s1 repaired");

    const step = await fixed(11, "test failed on s1.txt; repaired it");

    expect([step.kind, step.iid, step.sha]).toEqual(["wait", 11, sha]);
    expect(originHead(work, S1), "pushed").toBe(sha);
    const body = `merge-stack fix 1/3: test failed on s1.txt; repaired it (${sha.slice(0, 8)})`;
    expect(await notesOn(11)).toContain(body);
    const data = await record();
    expect(data.attempts).toEqual({ 11: 1 });
    expect(data.fixes).toEqual([{ iid: 11, sha, summary: "test failed on s1.txt; repaired it" }]);
    expect(data.writes.at(-1)).toMatchObject({ kind: "note", iid: 11, detail: body });
  });

  it("a fix whose record failed to save after the push is the run's own on the re-run", async () => {
    const red = await run();
    const sha = commitFix(red, "s1 repaired");
    // GitLab fails the first record save that comes after the push.
    const arm = () =>
      gitlab.onCall("updateNote", () => {
        if (originHead(work, S1) === sha) throw new Error("gitlab 502");
        arm();
      });
    arm();
    await expect(fixed(11, "repaired s1")).rejects.toThrow("gitlab 502");
    expect(originHead(work, S1), "pushed").toBe(sha);

    const step = await run();

    expect([step.kind, step.iid, step.sha], step.message).toEqual(["wait", 11, sha]);
    const data = await record();
    expect(data.attempts).toEqual({ 11: 1 });
    expect(data.fixes).toEqual([{ iid: 11, sha, summary: "repaired s1" }]);
    expect(data.writes.filter((w: { kind: string }) => w.kind === "rebaseline")).toEqual([]);
    const body = `merge-stack fix 1/3: repaired s1 (${sha.slice(0, 8)})`;
    expect(await notesOn(11)).toEqual([body]);
    expect(data.writes.at(-1)).toMatchObject({ kind: "note", iid: 11, detail: body });
  });

  it("a fix's note write is recorded only once the note is posted", async () => {
    const red = await run();
    const sha = commitFix(red, "s1 repaired");
    gitlab.onCall("createNote", () => {
      throw new Error("gitlab 502");
    });
    await expect(fixed(11, "repaired s1")).rejects.toThrow("gitlab 502");
    const body = `merge-stack fix 1/3: repaired s1 (${sha.slice(0, 8)})`;
    const notes = (await record()).writes.filter((w: { kind: string }) => w.kind === "note");
    expect(notes, "not listed: it was never posted").toEqual([]);
    expect((await record()).fixes).toEqual([{ iid: 11, sha, summary: "repaired s1" }]);

    await run();

    expect(await notesOn(11)).toEqual([body]);
    expect((await record()).writes.at(-1)).toMatchObject({ kind: "note", iid: 11, detail: body });
  });

  it("fixed refuses without exactly one new commit", async () => {
    const red = await run();

    const none = await fixed(11, "nothing");
    commitFix(red, "one");
    commitFix(red, "two");
    const two = await fixed(11, "two commits");

    for (const step of [none, two]) {
      expect(step.kind).toBe("red");
      expect(step.message).toMatch(/exactly one new commit/);
    }
    expect(two.message).toMatch(/found 2/);
    expect(originHead(work, S1), "nothing pushed").toBe(heads.s1);
    const data = await record();
    expect([data.attempts, data.fixes]).toEqual([{}, []]);
  });

  it("a fourth red is a hand-over listing three fix SHAs", async () => {
    const shas = await fixRedTimes(3);

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!11");
    expect(step.message).toContain("three fixes");
    for (const sha of shas) expect(step.message).toContain(sha.slice(0, 8));
    expect(stateOf(11)).toBe("opened");
    expect((await fixed(11, "a fourth")).kind).toBe("handover");
  });

  it("attempts survive a resume", async () => {
    await fixRedTimes(2);
    // A new process: nothing left on disk.
    const dir = (await run()).worktree;
    rmSync(dir, { recursive: true, force: true });

    const step = await run();

    expect([step.kind, step.attempt]).toEqual(["red", 3]);
    expect((await record()).attempts).toEqual({ 11: 2 });
  });

  it("a fix's tree is not reused as green", async () => {
    const red = await run();
    const fix = commitFix(red, "repaired");
    // Another commit with the fix's exact tree has a green pipeline.
    const twin = sh(red.worktree, ["commit-tree", `${fix}^{tree}`, "-p", heads.feature, "-m", "t"]);
    gitlab.setPipeline(11, twin, "success");
    await fixed(11, "repaired");

    const step = await run();

    expect([step.kind, step.iid, step.sha]).toEqual(["wait", 11, fix]);
    expect(stateOf(11)).toBe("opened");
    gitlab.setPipeline(11, fix, "success");
    const after = await run();
    expect(after.iid, after.message).not.toBe(11);
    expect(stateOf(11)).toBe("merged");
  });

  for (const status of ["canceled", "skipped"])
    it(`a ${status} pipeline hands over without spending a fix`, async () => {
      gitlab.setPipeline(11, heads.s1, status);

      const step = await run();

      expect(step.kind, step.message).toBe("handover");
      expect(step.message).toContain(`on !11 (${heads.s1.slice(0, 8)}) was ${status}`);
      expect(step.message).toContain("re-run it in GitLab");
      expect((await record()).attempts).toEqual({});
      expect(stateOf(11)).toBe("opened");
    });

  it("fixed refuses when the head's pipeline is not red", async () => {
    const red = await run();
    commitFix(red, "not needed");
    // The pipeline was re-run in the meantime and passed.
    gitlab.setPipeline(11, heads.s1, "success");

    const step = await fixed(11, "not needed");

    expect(step.kind, step.message).toBe("handover");
    expect(step.message).toContain(`!11's pipeline on ${heads.s1.slice(0, 8)} is success`);
    expect(step.message).toContain("re-run /hitl:merge-stack");
    expect(step.message).not.toContain("Run next");
    expect(originHead(work, S1), "nothing pushed").toBe(heads.s1);
    const data = await record();
    expect([data.attempts, data.fixes]).toEqual([{}, []]);
  });

  it("fixed refuses a fix commit whose subject is not fix(merge-stack): <what broke> — <what changed>", async () => {
    const red = await run();
    writeFileSync(join(red.worktree, "s1.txt"), "repaired\n");
    sh(red.worktree, ["add", "-A"]);
    sh(red.worktree, ["commit", "--quiet", "-m", "repair s1"]);

    const step = await fixed(11, "repaired");

    expect(step.kind, step.message).toBe("red");
    expect(step.message).toContain("fix(merge-stack): <what broke> — <what changed>");
    expect(step.message).toContain("repair s1");
    expect(originHead(work, S1), "nothing pushed").toBe(heads.s1);
    expect((await record()).fixes).toEqual([]);

    sh(red.worktree, [
      "commit",
      "--quiet",
      "--amend",
      "-m",
      "fix(merge-stack): s1 failed — repaired it",
    ]);
    const pushed = await fixed(11, "repaired");
    expect(pushed.kind, pushed.message).toBe("wait");
  });

  it("fixed refuses an MR outside the stack", async () => {
    await run();
    const step = await fixed(99, "elsewhere");
    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!99 is not an open MR of this stack");
  });
});

describe("a fix whose pipeline is skipped", () => {
  it("is a hand-over to re-run the pipeline, not a crash and not an attempt", async () => {
    const red = await run();
    const sha = commitFix(red, "repaired");
    await fixed(11, "repaired");
    gitlab.setPipeline(11, sha, "skipped");

    const step = await run();

    expect(step.kind, step.message).toBe("handover");
    expect(step.message).toContain(`fix 1/3 on !11 (${sha.slice(0, 8)})`);
    expect(step.message).toContain("re-run the pipeline in GitLab, then re-run /hitl:merge-stack");
    expect((await record()).attempts).toEqual({ 11: 1 });
    const again = await fixed(11, "once more");
    expect(again.kind).toBe("handover");
    expect((await record()).attempts).toEqual({ 11: 1 });

    gitlab.setPipeline(11, sha, "success");
    const after = await run();
    expect(after.iid, after.message).not.toBe(11);
    expect(stateOf(11)).toBe("merged");
  });

  it("on the umbrella's rebased head is the same hand-over, not a created pipeline", async () => {
    gitlab.setPipeline(11, heads.s1, "success");
    gitlab.onMerge(13, () => moveMain(work));
    let step: Step;
    for (let i = 0; ; i++) {
      step = await run();
      if (step.kind !== "wait" || step.iid === 10) break;
      gitlab.setPipeline(step.iid, step.sha, "success");
    }
    expect([step.kind, step.iid], step.message).toEqual(["wait", 10]);
    gitlab.setPipeline(10, step.sha, "failed");
    const red = await run();
    expect([red.kind, red.iid, red.attempt], red.message).toEqual(["red", 10, 1]);
    const sha = commitFix(red, "umbrella repaired", "f.txt");
    const waiting = await fixed(10, "umbrella repaired");
    expect([waiting.kind, waiting.iid, waiting.sha]).toEqual(["wait", 10, sha]);
    expect((await record()).umbrella.F).toBe(sha);
    gitlab.setPipeline(10, sha, "skipped");

    const later = () => Date.now() + 5 * 60_000;
    const skipped = await next({ ...ctx, now: later });

    expect(skipped.kind, skipped.message).toBe("handover");
    expect(skipped.message).toContain("re-run the pipeline in GitLab");
    expect(gitlab.calls.filter((c) => c.method === "createPipeline")).toEqual([]);
    expect((await record()).attempts).toEqual({ father: 1 });
  });
});

describe("the umbrella's fixes", () => {
  it("count under father, post on the umbrella, and the fixed head merges", async () => {
    gitlab.setPipeline(11, heads.s1, "success");
    let step: Step;
    for (let i = 0; ; i++) {
      step = await run();
      if (step.kind !== "wait" || step.iid === 10) break;
      gitlab.setPipeline(step.iid, step.sha, "success");
    }
    gitlab.setPipeline(10, step.sha, "failed");
    const red = await run();
    expect([red.kind, red.iid], red.message).toEqual(["red", 10]);
    const sha = commitFix(red, "umbrella repaired", "f.txt");

    const waiting = await fixed(10, "umbrella test; repaired f.txt");

    expect([waiting.kind, waiting.iid, waiting.sha]).toEqual(["wait", 10, sha]);
    expect(originHead(work, FEATURE)).toBe(sha);
    const data = await record();
    expect(data.attempts).toEqual({ father: 1 });
    expect(data.fixes).toEqual([{ iid: "father", sha, summary: "umbrella test; repaired f.txt" }]);
    expect(await notesOn(10)).toContain(
      `merge-stack fix 1/3: umbrella test; repaired f.txt (${sha.slice(0, 8)})`,
    );
    gitlab.setPipeline(10, sha, "success");
    const done = await run();
    expect(done.kind, done.message).toBe("done");
    expect(done.message).toContain(`${sha.slice(0, 8)} umbrella test; repaired f.txt`);
  });
});

describe("a fix's slice", () => {
  it("keeps its baseline, so a later restack of it still matches", async () => {
    const red = await run();
    const fix = commitFix(red, "s1 repaired");
    await fixed(11, "s1 repaired");
    // The base moves before the first merge: the whole stack is restacked, the fix included.
    moveMain(work);

    const step = await run();

    expect([step.kind, step.iid], step.message).toEqual(["wait", 11]);
    const s1 = originHead(work, S1);
    expect(s1).not.toBe(fix);
    expect(git(work, ["show", `${s1}:s1.txt`]).stdout).toBe("s1 repaired\n");
    expect(
      git(work, ["merge-base", "--is-ancestor", originHead(work, S1), originHead(work, S2)]).code,
    ).toBe(0);
  });
});

describe("the proof", () => {
  it("lists the fixes", () => {
    const data: any = newRecord(
      {
        base: "a".repeat(40),
        feature: { head: "b".repeat(40), fork: "a".repeat(40), fingerprint: "", patchIds: [] },
        slices: {},
      },
      { squashOption: "default_on", protectedBranches: [], resetOnPush: false },
    );
    data.fixes = [
      { iid: 11, sha: "1".repeat(40), summary: "lint; fixed import order" },
      { iid: "father", sha: "2".repeat(40), summary: "tsc; typed the prop" },
      { iid: 11, sha: "3".repeat(40), summary: "test; fixed the fixture" },
    ];
    const stack = { umbrella: { iid: 10, source: FEATURE, target: "main" } };

    const lines = renderProof(stack, data);

    const from = lines.indexOf("- Fixes:");
    expect(lines.slice(from, from + 6)).toEqual([
      "- Fixes:",
      "  - !11:",
      "    - 11111111 lint; fixed import order",
      "    - 33333333 test; fixed the fixture",
      `  - ${FEATURE} (!10):`,
      "    - 22222222 tsc; typed the prop",
    ]);
  });

  it("says when there were none", () => {
    const data: any = newRecord(
      { base: "a", feature: { head: "b", fork: "a", fingerprint: "", patchIds: [] }, slices: {} },
      null,
    );
    expect(renderProof({ umbrella: { source: FEATURE } }, data)).toContain("- Fixes: none");
  });
});
