// scripts/__tests__/merge-stack/umbrella.test.ts — the end of a run, through `next`, over a real
// git origin and the in-process fake GitLab: the umbrella's gate (its own green before the wipe,
// that green after a docs-only wipe, a fresh pipeline after a rebase onto a moved base), its
// merge, the final check and the proof.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeWorktree, fingerprint, git } from "../../../runtime/merge-stack/git.mjs";
import { next } from "../../../runtime/merge-stack/next.mjs";
import { MARKER, loadRecord, newRecord } from "../../../runtime/merge-stack/runRecord.mjs";
import { umbrellaStep } from "../../../runtime/merge-stack/umbrella.mjs";
import { type FakeClient, type FakeWorld, fakeClient } from "../helpers/merge-stack/fakeClient";
import { type Origin, branchFrom, commit, makeOrigin, sh } from "../helpers/merge-stack/gitFixture";
import {
  FEATURE,
  type Heads,
  buildStack,
  DOCS,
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
let ctx: Record<string, unknown>;

/** A three-slice stack, each slice's pipeline green on its original head; with `wipe`, the wipe. */
function setup({ wipe = false } = {}) {
  heads = buildStack(work, { docs: wipe });
  world = { mrs: threeSliceMrs(), bare: origin.bare };
  if (wipe) {
    buildWipe(work);
    world.mrs.push(wipeMr());
  }
  gitlab = fakeClient(world);
  ctx = {
    gitlab,
    repoRoot: work,
    umbrellaIid: 10,
    webBase: "https://gitlab.example/g/r",
    sleep: async () => {},
  };
  gitlab.setPipeline(11, heads.s1, "success");
  gitlab.setPipeline(12, heads.s2, "success");
  gitlab.setPipeline(13, heads.s3, "success");
}

beforeEach(() => {
  origin = makeOrigin();
  work = origin.work;
});

const worktrees = () =>
  git(work, ["worktree", "list", "--porcelain"])
    .stdout.split("\n")
    .filter((l) => l.startsWith("worktree ") && l.includes("merge-stack-"))
    .map((l) => l.slice("worktree ".length))
    .filter((d) => d !== work);

afterEach(() => {
  for (const d of worktrees()) closeWorktree(work, d);
  origin.cleanup();
});

const run = (over: Record<string, unknown> = {}): Promise<Step> => next({ ...ctx, ...over });
const record = async () => (await loadRecord(gitlab, 10))?.data;
const mr = (iid: number) => world.mrs.find((m) => m.iid === iid);
const callsOf = (method: string, iid?: number | string) =>
  gitlab.calls.filter((c) => c.method === method && (iid === undefined || c.args[0] === iid));
const later = (minutes: number) => () => Date.now() + minutes * 60_000;

/** Call `next` until it stops waiting, turning each waited pipeline green. */
async function drive(): Promise<Step> {
  for (let i = 0; i < 12; i++) {
    const step = await run();
    if (step.kind !== "wait") return step;
    gitlab.setPipeline(step.iid, step.sha, "success");
  }
  throw new Error("still waiting after 12 calls");
}

/** Run until `next` waits on the umbrella's pipeline, turning slice pipelines green. */
async function untilUmbrellaWaits(): Promise<Step> {
  for (let i = 0; i < 10; i++) {
    const step = await run();
    if (step.kind !== "wait") throw new Error(`stopped: ${step.message}`);
    if (step.iid === 10) return step;
    gitlab.setPipeline(step.iid, step.sha, "success");
  }
  throw new Error("still waiting after 10 calls");
}

/** The base moves the moment slice 3 merges: the umbrella stage rebases the feature branch. */
function baseMovesAtTheEnd() {
  const seen: { merged?: string; moved?: string } = {};
  gitlab.onMerge(13, () => {
    seen.merged = originHead(work, FEATURE);
    seen.moved = moveMain(work);
  });
  return seen;
}

describe("the umbrella", () => {
  it("merges the umbrella and proves it", async () => {
    setup();
    const step = await drive();

    expect(step.kind, step.message).toBe("done");
    expect(mr(10)?.state).toBe("merged");
    const data = await record();
    expect(data.umbrella.outcome).toBe("done");
    const note = (await gitlab.listNotes(10)).find((n) => n.body.includes(MARKER));
    expect(note?.body).toContain("Final check: done");
    expect(note?.body.match(/contents ✓/g)).toHaveLength(3);
    for (const [i, iid] of [11, 12, 13].entries()) {
      const squash = mr(iid)?.squash_commit_sha as string;
      expect(data.merges[i].commit).toBe(squash);
      expect(note?.body).toContain(`!${iid} — merged as ${squash.slice(0, 8)}`);
    }
    expect(step.message).toContain("Final check: done");
    expect(step.message).toContain("Proof: https://gitlab.example/g/r/-/merge_requests/10#note_");
  });

  it("a finished run removes its worktree", async () => {
    setup();
    await untilUmbrellaWaits();
    expect(worktrees()).toHaveLength(1);

    expect((await drive()).kind).toBe("done");

    expect(worktrees()).toEqual([]);
  });

  it("no wipe MR: the umbrella's own pipeline gates", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    expect(waiting.sha).toBe(originHead(work, FEATURE));
    gitlab.setPipeline(10, waiting.sha, "running");

    expect((await run()).kind).toBe("wait");
    expect(mr(10)?.state).toBe("opened");

    gitlab.setPipeline(10, waiting.sha, "success");
    expect((await run()).kind).toBe("done");
  });

  it("with two pipelines for one SHA, the newest gates", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    gitlab.setPipeline(10, waiting.sha, "running");

    expect((await run()).kind).toBe("wait");

    gitlab.setPipeline(10, waiting.sha, "failed");
    gitlab.setPipeline(10, waiting.sha, "success");
    expect((await run()).kind).toBe("done");
  });

  it("rebases a feature branch the base moved past", async () => {
    setup();
    const seen = baseMovesAtTheEnd();

    const waiting = await untilUmbrellaWaits();

    expect(waiting.sha, "the feature branch was rebased").not.toBe(seen.merged);
    expect(originHead(work, FEATURE), "and pushed").toBe(waiting.sha);
    const { umbrella } = await record();
    expect(umbrella.F).toBe(waiting.sha);
    expect(umbrella.B).toBe(seen.moved);
    expect(umbrella.fingerprint).toBe(fingerprint(work, seen.moved as string, waiting.sha));

    gitlab.setPipeline(10, waiting.sha, "success");
    const step = await run();
    expect(step.kind, step.message).toBe("done");
    expect((await record()).umbrella.outcome).toBe("done");
  });

  it("a feature rebase that loses a change is a fault", async () => {
    setup();
    const seen = baseMovesAtTheEnd();
    ctx.hooks = {
      beforeFeatureRebase: (u: { fingerprint: string }) => {
        u.fingerprint = "0".repeat(40);
      },
    };

    const again = await drive();

    expect(again.kind).toBe("handover");
    expect(again.message).toContain(FEATURE);
    expect(again.message).toContain("nothing was pushed");
    expect(mr(10)?.state).toBe("opened");
    expect(callsOf("merge", 10)).toEqual([]);
    expect(originHead(work, FEATURE)).toBe(seen.merged);
    expect((await record()).umbrella).toBeNull();
  });

  it("a base that moved: rebase, fingerprint check, then a fresh pipeline is created when none appears in 2 minutes", async () => {
    setup();
    baseMovesAtTheEnd();
    const waiting = await untilUmbrellaWaits();

    const soon = await run({ now: later(1) });
    expect(soon.kind).toBe("wait");
    expect(callsOf("createPipeline")).toEqual([]);

    const created = await run({ now: later(3) });

    expect([created.kind, created.iid, created.sha]).toEqual(["wait", 10, waiting.sha]);
    expect(callsOf("createPipeline")).toEqual([{ method: "createPipeline", args: [FEATURE] }]);
    const data = await record();
    expect(data.writes.at(-1)).toMatchObject({ kind: "create-pipeline", iid: 10 });
    expect(data.umbrella.created.sha).toBe(waiting.sha);

    expect((await run({ now: later(4) })).kind, "the created pipeline is running").toBe("wait");
    expect(callsOf("createPipeline")).toHaveLength(1);
    gitlab.setPipeline(10, waiting.sha, "success");
    expect((await run({ now: later(5) })).kind).toBe("done");
  });

  it("a rebased feature head whose commit says [skip ci] and whose pipeline is skipped gets a created pipeline", async () => {
    setup();
    baseMovesAtTheEnd();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "skipped");

    const step = await run({ now: later(3) });

    expect([step.kind, step.iid]).toEqual(["wait", 10]);
    expect(callsOf("createPipeline")).toHaveLength(1);
  });

  it("a skipped pipeline on the rebased head inside the 2 minutes waits with the time a pipeline is created", async () => {
    setup();
    baseMovesAtTheEnd();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "skipped");

    const step = await run({ now: later(1) });

    expect([step.kind, step.iid, step.sha]).toEqual(["wait", 10, waiting.sha]);
    const { pushedAt } = await record();
    expect(step.createAt).toBe(new Date(Date.parse(pushedAt[FEATURE]) + 2 * 60_000).toISOString());
    expect(callsOf("createPipeline")).toEqual([]);
  });

  it("a created pipeline that is skipped too is a hand-over", async () => {
    setup();
    world.createdStatus = "skipped";
    baseMovesAtTheEnd();
    const waiting = await untilUmbrellaWaits();
    expect((await run({ now: later(3) })).kind).toBe("wait");

    const step = await run({ now: later(4) });

    expect(step.kind).toBe("handover");
    expect(step.message).toBe(
      `Hand over: GitLab skipped the pipeline created for ${waiting.sha.slice(0, 8)} on !10; start one in GitLab, then re-run.`,
    );
    expect(mr(10)?.state).toBe("opened");
  });

  it('GitLab refusing to create the pipeline (400 "No stages / jobs") is a hand-over naming its message', async () => {
    setup();
    world.createPipelineAnswer = {
      status: 400,
      message: { base: ["No stages / jobs for this pipeline."] },
    };
    baseMovesAtTheEnd();
    await untilUmbrellaWaits();

    const step = await run({ now: later(3) });

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!10");
    expect(step.message).toContain("No stages / jobs for this pipeline.");
    expect(
      (await record()).writes.some((w: { kind: string }) => w.kind === "create-pipeline"),
    ).toBe(false);
  });

  it("a skipped pipeline on a head the run did not rebase is a hand-over, not a created one", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "skipped");

    const step = await run({ now: later(3) });

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("skipped");
    expect(callsOf("createPipeline")).toEqual([]);
  });

  it("resumes after a crash post-merge", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    // The crash: the umbrella merged, the run never recorded it.
    await gitlab.merge(10, { sha: waiting.sha, squash: true });
    expect((await record()).umbrella.outcome).toBeNull();

    const step = await run();

    expect(step.kind, step.message).toBe("done");
    expect(callsOf("merge", 10)).toHaveLength(1);
    expect((await record()).umbrella.outcome).toBe("done");
    expect(step.message).toContain("merged without this run recording it");
  });

  it("an umbrella merged by hand before the run reached it is reported, not proved", async () => {
    setup();
    (world.pipelines as Record<number, unknown[]>)[12] = []; // slice 2 has no green yet
    const first = await run();
    expect([first.kind, first.iid]).toEqual(["wait", 12]);
    const sha = originHead(work, FEATURE);
    expect((await gitlab.merge(10, { sha, squash: true })).status).toBe(200);

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!10 was merged outside this run");
    expect(worktrees(), "the hand-over is terminal").toEqual([]);
  });

  it("an umbrella merge GitLab has not given a merge commit yet is a hand-over, not a crash", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    const made: Record<string, unknown> = {};
    gitlab.onMerge(10, () => {
      const m = mr(10) as Record<string, unknown>;
      for (const key of ["merge_commit_sha", "squash_commit_sha"]) {
        made[key] = m[key];
        delete m[key];
      }
    });

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!10 is merged");
    expect(step.message).toContain("merge commit");
    expect(mr(10)?.state).toBe("merged");

    const again = await run();
    expect(again.kind, "the re-run waits on GitLab too").toBe("handover");
    expect(again.message).toContain("merge commit");

    Object.assign(mr(10) as Record<string, unknown>, made);
    const done = await run();
    expect(done.kind, done.message).toBe("done");
    expect((await record()).umbrella.M).toBe(made.merge_commit_sha);
  });

  it("another commit landing on the base while the umbrella merges is explained, not failed", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    const other = moveMain(work);
    gitlab.setPipeline(10, waiting.sha, "success");

    const step = await run();

    expect(step.kind, step.message).toBe("done");
    expect(callsOf("createPipeline")).toEqual([]);
    const { umbrella } = await record();
    expect(umbrella.F).toBe(waiting.sha);
    expect(umbrella.outcome).toBe("done-with-explanation");
    expect(umbrella.landed).toEqual([`${other} main: unrelated`]);
    expect(step.message).toContain("Final check: done with explanation");
    expect(step.message).toContain(`also on main in the window: ${other.slice(0, 8)}`);
  });

  it("hands over when the umbrella approval is gone", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    gitlab.onCall("merge", () => gitlab.setApproved(10, false));

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!10");
    expect(step.message).toContain("405");
    expect(mr(10)?.state).toBe("opened");
  });

  it("a base that conflicts with the umbrella at merge is a hand-over; the operator's merge of it is listed", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    moveMain(work);
    gitlab.mergeStatus(10, "conflict");

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!10");
    expect(step.message).toContain("detailed_merge_status: conflict");
    expect(mr(10)?.state).toBe("opened");

    sh(work, ["checkout", "--quiet", "-B", FEATURE, `origin/${FEATURE}`]);
    sh(work, ["merge", "--quiet", "--no-edit", "origin/main"]);
    sh(work, ["push", "--quiet", "origin", FEATURE]);
    const merged = sh(work, ["rev-parse", "HEAD"]);
    gitlab.mergeStatus(10, "conflict", 0);
    gitlab.setPipeline(10, merged, "success");

    const done = await run();

    expect(done.kind, done.message).toBe("done");
    expect((await record()).writes.at(-1)).toMatchObject({
      kind: "rebaseline",
      branch: FEATURE,
      detail: `changed outside the run: ${waiting.sha.slice(0, 8)} → ${merged.slice(0, 8)}`,
    });
  });

  it("a lost file gives failed, naming the file and the merge commit to revert", async () => {
    setup();
    gitlab.dropOnMerge(10, "c.txt");

    const step = await drive();

    expect(step.kind).toBe("failed");
    expect(step.message).toContain("c.txt");
    expect(step.message).toMatch(/revert/i);
    const { umbrella } = await record();
    expect(umbrella.outcome).toBe("failed");
    expect(umbrella.differing).toEqual(["c.txt"]);
    expect(step.message).toContain(umbrella.M);
    expect(worktrees()).toEqual([]);
  });

  it("a failed check with no differing stack file says so", async () => {
    const data = {
      ...newRecord(
        {
          base: "a".repeat(40),
          feature: { head: "b".repeat(40), fork: "a".repeat(40), fingerprint: "", patchIds: [] },
          slices: {},
        },
        null,
      ),
      umbrella: {
        F: "b".repeat(40),
        B: "a".repeat(40),
        M: "c".repeat(40),
        outcome: "failed",
        landed: [],
        differing: [],
      },
    };
    const stack = { umbrella: { iid: 10, source: FEATURE, target: "main", state: "merged" } };
    const umbrellaCtx = { save: async () => {}, noteUrl: () => "https://gitlab.example/note" };

    const step = await umbrellaStep(umbrellaCtx, stack, data);

    expect(step.kind).toBe("failed");
    expect(step.message).not.toMatch(/These files differ[^\n]*: \n/);
    expect(step.message).toMatch(/no file the stack touched differs/i);
  });

  it("no pipeline on a feature head the run never pushed hands over after 60 minutes", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    expect((await record()).pushed[FEATURE]).toBeUndefined();

    expect((await run({ now: later(59) })).kind).toBe("wait");
    const step = await run({ now: later(61) });

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("no pipeline appeared on !10");
    expect(step.message).toContain(waiting.sha.slice(0, 8));
  });

  it("an operator fix on the feature branch after a red umbrella pipeline is listed", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "failed");
    const red = await run();
    expect([red.kind, red.iid]).toEqual(["red", 10]);
    expect(red.message).toContain("!10");
    const fixed = commit(work, FEATURE, { "f.txt": "f1\nf2\nfix\n" }, "fix");
    gitlab.setPipeline(10, fixed, "success");

    const step = await run();

    expect(step.kind, step.message).toBe("done");
    const data = await record();
    expect(data.writes.at(-1)).toMatchObject({ kind: "rebaseline", branch: FEATURE });
    expect(data.umbrella.F).toBe(fixed);
    expect(data.umbrella.outcome).toBe("done");
    expect(step.message).toContain(`rebaseline ${FEATURE}: changed outside the run`);
  });

  it("a feature branch pushed after a green verdict is re-baselined, not refused", async () => {
    setup();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    const pushed = commit(work, FEATURE, { "f.txt": "f1\nf2\nlate\n" }, "late");

    const step = await run();

    expect([step.kind, step.iid, step.sha]).toEqual(["wait", 10, pushed]);
    expect(callsOf("merge", 10)).toEqual([]);
    expect((await record()).writes.at(-1)).toMatchObject({ kind: "rebaseline", branch: FEATURE });
  });

  it("a feature branch changed off its base during the umbrella stage hands over", async () => {
    setup();
    baseMovesAtTheEnd();
    const waiting = await untilUmbrellaWaits();
    branchFrom(work, FEATURE, "main~1");
    commit(work, FEATURE, { "f.txt": "elsewhere\n" }, "rebuilt off main");

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("feat/x was changed but is not on main");
    expect((await record()).umbrella.F).toBe(waiting.sha);
  });
});

describe("the umbrella after the wipe MR", () => {
  it("waits for the umbrella's green before the wipe merges", async () => {
    setup({ wipe: true });

    const waiting = await untilUmbrellaWaits();

    expect(waiting.sha).toBe(originHead(work, FEATURE));
    expect(waiting.message).toContain("wipe");
    expect(mr(14)?.state).toBe("opened");
    expect(callsOf("merge", 14)).toEqual([]);
    gitlab.setPipeline(10, waiting.sha, "running");
    expect((await run()).kind).toBe("wait");
    expect(mr(14)?.state).toBe("opened");
  });

  it("the pre-wipe green stands after a docs-only wipe", async () => {
    setup({ wipe: true });
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");

    const step = await run();

    expect(step.kind, step.message).toBe("done");
    expect(mr(14)?.state).toBe("merged");
    expect(mr(10)?.state).toBe("merged");
    const data = await record();
    expect(data.preWipe).toBe(waiting.sha);
    expect(data.umbrella.F).not.toBe(waiting.sha);
    expect(callsOf("createPipeline")).toEqual([]);
    const merges = gitlab.calls.filter((c) => c.method === "merge").map((c) => c.args[0]);
    expect(merges).toEqual([11, 12, 13, 14, 10]);
    const tree = sh(work, ["ls-tree", "-r", "--name-only", originHead(work, "main")]);
    expect(tree).not.toContain("docs/superpowers/");
  });

  it("a code push onto the feature branch after the wipe merged is a hand-over at the gate", async () => {
    setup({ wipe: true });
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    // The run stops right after the wipe merges; meanwhile code lands on the feature branch.
    // The wipe's merge is recorded (the first save after it); the run stops at the next save.
    gitlab.onMerge(14, () =>
      gitlab.onCall("updateNote", () =>
        gitlab.onCall("updateNote", () => {
          commit(work, FEATURE, { "x.txt": "x\n" }, "a code change after the wipe");
          throw new Error("crash");
        }),
      ),
    );
    await expect(run()).rejects.toThrow("crash");

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("x.txt");
    expect(step.message).toContain("outside docs/superpowers/");
    expect(mr(10)?.state).toBe("opened");
    expect(callsOf("merge", 10)).toEqual([]);
  });

  it("a wipe that landed leaving a docs file holds the umbrella until the branch is restored", async () => {
    setup({ wipe: true });
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    gitlab.dropOnMerge(14, "docs");

    const first = await run();
    expect(first.kind).toBe("handover");
    expect(first.message).toContain("!14 landed with different contents");
    expect(mr(14)?.state).toBe("merged");

    const again = await run();

    expect(again.kind).toBe("handover");
    expect(again.message).toContain("!14 landed with different contents");
    expect(mr(10)?.state).toBe("opened");
    expect(callsOf("merge", 10)).toEqual([]);

    const deleted = Object.fromEntries(DOCS.map((d) => [d, null]));
    commit(work, FEATURE, deleted, "restore the wipe");
    const done = await run();
    expect(done.kind, done.message).toBe("done");
    const data = await record();
    expect(data.merges.find((m: { iid: number }) => m.iid === 14)).toMatchObject({
      ok: true,
      restored: true,
    });
  });

  it("a wipe that landed leaving a docs file, the run stopping before it recorded it, is checked on the re-run", async () => {
    setup({ wipe: true });
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    gitlab.dropOnMerge(14, "docs");
    gitlab.onMerge(14, () => {
      throw new Error("crash");
    });
    await expect(run()).rejects.toThrow("crash");

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain("!14 landed with different contents");
    expect(mr(10)?.state).toBe("opened");
    expect(callsOf("merge", 10)).toEqual([]);
    const data = await record();
    expect(data.merges.find((m: { iid: number }) => m.iid === 14)).toMatchObject({ ok: false });
    expect(data.umbrella).toBeNull();
  });

  it("a wipe merged by a run that stopped before recording it is checked and recorded on the re-run", async () => {
    setup({ wipe: true });
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    gitlab.onMerge(14, () => {
      throw new Error("crash");
    });
    await expect(run()).rejects.toThrow("crash");
    expect((await record()).merges.some((m: { iid: number }) => m.iid === 14)).toBe(false);

    const step = await run();

    expect(step.kind, step.message).toBe("done");
    const data = await record();
    const squash = mr(14)?.squash_commit_sha as string;
    expect(data.merges.find((m: { iid: number }) => m.iid === 14)).toMatchObject({
      head: mr(14)?.sha,
      commit: squash,
      ok: true,
    });
    expect(step.message).toContain(`!14 — merged as ${squash.slice(0, 8)}`);
  });

  it("a rebase push whose record never saved is the run's own on the re-run, not an outside change", async () => {
    setup({ wipe: true });
    baseMovesAtTheEnd();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    ctx.hooks = {
      beforeFeatureRebase: () =>
        gitlab.onCall("updateNote", () => {
          throw new Error("GitLab 502");
        }),
    };
    await expect(run()).rejects.toThrow("GitLab 502");
    delete ctx.hooks;
    const rebased = originHead(work, FEATURE);
    expect(mr(14)?.state).toBe("merged");

    const step = await run();

    expect([step.kind, step.iid, step.sha], step.message).toEqual(["wait", 10, rebased]);
    expect((await run({ now: later(3) })).kind).toBe("wait");
    expect(callsOf("createPipeline")).toHaveLength(1);
    gitlab.setPipeline(10, rebased, "success");
    const done = await run({ now: later(4) });
    expect(done.kind, done.message).toBe("done");
  });

  it("a docs file the base already holds is not one the umbrella must remove", async () => {
    setup({ wipe: true });
    const leaked = "docs/superpowers/specs/leaked-design.md";
    gitlab.onMerge(13, () => commit(work, "main", { [leaked]: "leaked\n" }, "main: a leaked doc"));
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");

    const step = await run();

    expect([step.kind, step.iid], step.message).toEqual(["wait", 10]);
    gitlab.setPipeline(10, step.sha, "success");
    const done = await run();
    expect(done.kind, done.message).toBe("done");
    expect(sh(work, ["ls-tree", "-r", "--name-only", originHead(work, "main")])).toContain(leaked);
  });

  it("an operator push that brings a transient doc back is a hand-over, not merged behind a green", async () => {
    setup({ wipe: true });
    baseMovesAtTheEnd();
    const waiting = await untilUmbrellaWaits();
    gitlab.setPipeline(10, waiting.sha, "success");
    const rebased = await run();
    expect([rebased.kind, rebased.iid]).toEqual(["wait", 10]);
    gitlab.setPipeline(10, rebased.sha, "failed");
    expect((await run()).kind).toBe("red");
    const fixed = commit(
      work,
      FEATURE,
      { "f.txt": "f1\nf2\nfix\n", [DOCS[0]]: "back\n" },
      "fix, and a doc back",
    );
    gitlab.setPipeline(10, fixed, "success");

    const step = await run();

    expect(step.kind).toBe("handover");
    expect(step.message).toContain(DOCS[0]);
    expect(step.message).not.toContain("Remove them from main");
    expect(mr(10)?.state).toBe("opened");
    expect(callsOf("merge", 10)).toEqual([]);
  });
});
