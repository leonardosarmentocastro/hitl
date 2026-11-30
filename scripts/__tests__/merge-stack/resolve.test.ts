// scripts/__tests__/merge-stack/resolve.test.ts — restack conflicts left for resolving and
// `continue`, over a real git origin and the in-process fake GitLab. Ported from the original's
// resolve.test.mjs, with the deleted-file bug, the resolved commit's patch-ids and the feature
// branch's rebase onto a moved base added.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  closeWorktree,
  fingerprint,
  git,
  perCommitPatchIds,
} from "../../../runtime/merge-stack/git.mjs";
import { next } from "../../../runtime/merge-stack/next.mjs";
import { renderProof } from "../../../runtime/merge-stack/proof.mjs";
import { recordFix } from "../../../runtime/merge-stack/fixes.mjs";
import { continueRebase } from "../../../runtime/merge-stack/resolve.mjs";
import { loadRecord, saveRecord } from "../../../runtime/merge-stack/runRecord.mjs";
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
  STACK,
  buildStack,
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

const run = (): Promise<Step> => next(ctx);
const cont = (note = NOTE): Promise<Step> => continueRebase(ctx, { note });
const record = async () => (await loadRecord(gitlab, 10))?.data;
const notesOn = async (iid: number) => (await gitlab.listNotes(iid)).map((n) => n.body);

/** Rewrite the run record the way a later or earlier run would have left it. */
async function editRecord(change: (data: any) => void) {
  const loaded = await loadRecord(gitlab, 10);
  if (!loaded) throw new Error("no run record");
  change(loaded.data);
  await saveRecord(gitlab, 10, loaded.noteId, loaded.data, renderProof(STACK, loaded.data));
}

const rebasing = (dir: string) => {
  const path = git(dir, ["rev-parse", "--git-path", "rebase-merge"]).stdout;
  return existsSync(resolve(dir, path.trim()));
};

const NOTE = "kept main's wording and the slice's new value";

/** Every slice's pipeline green on every head it is waited on. */
async function drive(): Promise<Step> {
  for (let i = 0; i < 12; i++) {
    const step = await run();
    if (step.kind !== "wait" || step.iid === 10) return step;
    gitlab.setPipeline(step.iid, step.sha, "success");
  }
  throw new Error("still waiting after 12 calls");
}

/** Slice 1 and `main` both edit line 5 of a.txt: step 1 conflicts on it. */
async function conflictOnSliceOne() {
  const s1 = commit(work, S1, { "a.txt": withLine(5, "slice five") }, "s1: a");
  commit(work, "main", { "a.txt": withLine(5, "main five") }, "main: a");
  const step = await run();
  expect(step.kind, step.message).toBe("conflict");
  return { step, s1 };
}

const resolveIn = (step: Step) =>
  writeFileSync(join(step.worktree, "a.txt"), withLine(5, "main five, slice five"));

describe("a restack conflict", () => {
  it("is left for resolving", async () => {
    const { step, s1 } = await conflictOnSliceOne();

    expect([step.branch, step.iid, step.files]).toEqual([S1, 11, ["a.txt"]]);
    expect(step.message).toContain("run continue");
    expect(rebasing(step.worktree), "the rebase is left in progress").toBe(true);
    expect(readFileSync(join(step.worktree, "a.txt"), "utf8")).toMatch(/<{7}/);
    expect(originHead(work, S1), "nothing pushed").toBe(s1);
    expect((await record()).rebaseInProgress).toMatchObject({
      branch: S1,
      onto: originHead(work, FEATURE),
      from: s1,
      files: ["a.txt"],
    });
  });

  it("continue refuses while markers remain", async () => {
    const { step, s1 } = await conflictOnSliceOne();

    const again = await cont();

    expect(again.kind).toBe("conflict");
    expect(again.message).toMatch(/conflict markers remain in a\.txt/);
    expect(rebasing(step.worktree), "still in progress").toBe(true);
    expect(originHead(work, S1), "nothing pushed").toBe(s1);
    expect((await record()).resolved).toEqual([]);
  });

  it("continue completes the restack, records the resolution, and posts the note", async () => {
    const { step } = await conflictOnSliceOne();
    resolveIn(step);

    const after = await cont();

    expect([after.kind, after.iid], after.message).toEqual(["wait", 11]);
    const s1 = originHead(work, S1);
    expect(after.sha).toBe(s1);
    expect(git(work, ["show", `${s1}:a.txt`]).stdout).toBe(withLine(5, "main five, slice five"));
    for (const [branch, parent] of [
      [S2, S1],
      [S3, S2],
    ]) {
      const ok = git(work, [
        "merge-base",
        "--is-ancestor",
        originHead(work, parent),
        originHead(work, branch),
      ]);
      expect(ok.code, `${branch} restacked on ${parent}`).toBe(0);
    }
    const data = await record();
    expect(data.rebaseInProgress).toBeNull();
    expect(data.resolved).toHaveLength(1);
    expect(data.resolved[0]).toMatchObject({ branch: S1, files: ["a.txt"], note: NOTE });
    const body = `merge-stack resolved a conflict in a.txt: ${NOTE}`;
    expect(await notesOn(11)).toContain(body);
    expect(data.writes.at(-1)).toMatchObject({ kind: "note", iid: 11, detail: body });
    const proof = (await notesOn(10)).join("\n");
    expect(proof).toContain(`${S1}: a.txt — ${NOTE}`);
    expect(proof).toContain("+main five, slice five");
  });

  it("continue accepts a line of seven = that is not part of a marker block", async () => {
    const { step } = await conflictOnSliceOne();
    // An rST heading underline under a seven-letter title.
    const text = `Install\n=======\n${withLine(5, "main five, slice five")}`;
    writeFileSync(join(step.worktree, "a.txt"), text);

    const after = await cont();

    expect([after.kind, after.iid], after.message).toEqual(["wait", 11]);
    expect(git(work, ["show", `${originHead(work, S1)}:a.txt`]).stdout).toBe(text);
  });

  it("continue refuses a marker block's closing line left alone", async () => {
    const { step } = await conflictOnSliceOne();
    writeFileSync(join(step.worktree, "a.txt"), `${withLine(5, "main five")}>>>>>>> s1: a\n`);

    const again = await cont();

    expect(again.kind).toBe("conflict");
    expect(again.message).toMatch(/conflict markers remain in a\.txt/);
  });

  it("a resolution whose record failed to save after the push is the run's own on the re-run", async () => {
    const { step, s1 } = await conflictOnSliceOne();
    resolveIn(step);
    // GitLab fails the first record save that comes after the push.
    const arm = () =>
      gitlab.onCall("updateNote", () => {
        if (originHead(work, S1) !== s1) throw new Error("gitlab 502");
        arm();
      });
    arm();
    await expect(cont()).rejects.toThrow("gitlab 502");
    const pushed = originHead(work, S1);
    expect(pushed, "pushed").not.toBe(s1);

    const after = await run();

    expect([after.kind, after.iid], after.message).toEqual(["wait", 11]);
    expect(originHead(work, S1)).toBe(pushed);
    const data = await record();
    expect(data.rebaseInProgress).toBeNull();
    expect(data.resolved).toHaveLength(1);
    expect(data.resolved[0]).toMatchObject({ branch: S1, commit: pushed, note: NOTE });
    const outside = data.writes.filter((w: { kind: string }) =>
      ["rebaseline", "accept-drop"].includes(w.kind),
    );
    expect(outside).toEqual([]);
    const body = `merge-stack resolved a conflict in a.txt: ${NOTE}`;
    expect(await notesOn(11)).toEqual([body]);
    expect(data.writes.at(-1)).toMatchObject({ kind: "note", iid: 11, detail: body });
  });

  it("a resolution's note write is recorded only once the note is posted", async () => {
    const { step } = await conflictOnSliceOne();
    resolveIn(step);
    gitlab.onCall("createNote", () => {
      throw new Error("gitlab 502");
    });
    await expect(cont()).rejects.toThrow("gitlab 502");
    const notes = (await record()).writes.filter((w: { kind: string }) => w.kind === "note");
    expect(notes, "not listed: it was never posted").toEqual([]);

    await run();

    const body = `merge-stack resolved a conflict in a.txt: ${NOTE}`;
    expect(await notesOn(11)).toEqual([body]);
    expect((await record()).writes.at(-1)).toMatchObject({ kind: "note", iid: 11, detail: body });
  });

  it("the resolved commit is recorded with both patch-ids and is the only accepted mismatch", async () => {
    const { step, s1 } = await conflictOnSliceOne();
    resolveIn(step);
    const before = perCommitPatchIds(work, heads.feature, s1);

    const after = await cont();

    expect(after.kind, after.message).toBe("wait");
    const head = originHead(work, S1);
    const [resolved] = (await record()).resolved;
    expect(resolved.commit).toBe(head);
    expect(resolved.oldPatchId).toBe(fingerprint(work, `${s1}^`, s1));
    expect(resolved.newPatchId).toBe(fingerprint(work, `${head}^`, head));
    expect(resolved.newPatchId).not.toBe(resolved.oldPatchId);
    expect(resolved.diff).toContain("+main five, slice five");
    const now = perCommitPatchIds(work, originHead(work, FEATURE), head);
    expect(now.filter((id: string) => !before.includes(id))).toEqual([resolved.newPatchId]);
    expect(before.filter((id: string) => !now.includes(id))).toEqual([resolved.oldPatchId]);
    expect((await record()).baseline.slices[S1].patchIds).toEqual(now);
  });

  it("an unresolved commit with a changed patch-id is still a hand-over", async () => {
    // Slice 1 has a commit after the conflicting one.
    commit(work, S1, { "a.txt": withLine(5, "slice five") }, "s1: a");
    const later = commit(work, S1, { "s1b.txt": "later\n" }, "s1: later");
    commit(work, "main", { "a.txt": withLine(5, "main five") }, "main: a");
    const step = await run();
    expect(step.kind, step.message).toBe("conflict");
    await editRecord((data) => {
      // As if the later commit's change had come out of the replay different.
      data.rebaseInProgress.patchIds[data.rebaseInProgress.patchIds.length - 1] = "0".repeat(40);
    });
    resolveIn(step);

    const after = await cont();

    expect(after.kind, after.message).toBe("handover");
    expect(after.message).toContain(S1);
    expect(after.message).toContain("s1: later");
    expect(after.message).toContain("not the resolved one");
    expect(originHead(work, S1), "nothing pushed").toBe(later);
    expect((await record()).resolved).toEqual([]);
  });

  it("a resolution that deletes a conflicted file continues", async () => {
    // Slice 1 edits a.txt and adds s1b.txt in one commit; main deletes a.txt.
    const s1 = commit(
      work,
      S1,
      { "a.txt": withLine(5, "slice five"), "s1b.txt": "b\n" },
      "s1: a and b",
    );
    commit(work, "main", { "a.txt": null }, "main: drop a");
    const step = await run();
    expect([step.kind, step.files], step.message).toEqual(["conflict", ["a.txt"]]);
    // Resolved the way git's own hint says: `git rm`.
    sh(step.worktree, ["rm", "--quiet", "a.txt"]);

    const after = await cont("main removed a.txt; the slice's edit to it is dropped with it");

    expect([after.kind, after.iid], after.message).toEqual(["wait", 11]);
    const head = originHead(work, S1);
    expect(head).not.toBe(s1);
    expect(git(work, ["ls-tree", "--name-only", head]).stdout.split("\n")).not.toContain("a.txt");
    expect(git(work, ["ls-tree", "--name-only", head]).stdout.split("\n")).toContain("s1b.txt");
    const [resolved] = (await record()).resolved;
    expect(resolved).toMatchObject({ branch: S1, files: ["a.txt"], commit: head });
  });

  it("a resolution that deletes a file the slice deleted continues", async () => {
    // Slice 1 deletes a.txt and adds s1b.txt in one commit; main edits a.txt.
    const s1 = commit(work, S1, { "a.txt": null, "s1b.txt": "b\n" }, "s1: drop a, add b");
    commit(work, "main", { "a.txt": withLine(5, "main five") }, "main: a");
    const step = await run();
    expect([step.kind, step.files], step.message).toEqual(["conflict", ["a.txt"]]);
    sh(step.worktree, ["rm", "--quiet", "a.txt"]);

    const after = await cont("the slice removes a.txt; main's edit to it goes with it");

    expect([after.kind, after.iid], after.message).toEqual(["wait", 11]);
    const head = originHead(work, S1);
    expect(head).not.toBe(s1);
    const tree = git(work, ["ls-tree", "--name-only", head]).stdout.split("\n");
    expect(tree).not.toContain("a.txt");
    expect(tree).toContain("s1b.txt");
    const [resolved] = (await record()).resolved;
    expect(resolved).toMatchObject({ branch: S1, files: ["a.txt"], commit: head });
  });

  it("other slices must still match", async () => {
    const { step } = await conflictOnSliceOne();
    await editRecord((data) => {
      data.baseline.slices[S3].fingerprint = "0".repeat(40);
    });
    resolveIn(step);

    const after = await cont();

    expect(after.kind).toBe("handover");
    expect(after.message).toContain(S3);
    expect(after.message).not.toMatch(/feat\/x-slice-1\b/);
  });

  it("a stale rebase is aborted on the next run", async () => {
    const { step } = await conflictOnSliceOne();
    // The session dies halfway through resolving.
    writeFileSync(join(step.worktree, "a.txt"), "half resolved\n");

    const again = await run();

    expect([again.kind, again.branch, again.files]).toEqual(["conflict", S1, ["a.txt"]]);
    const text = readFileSync(join(again.worktree, "a.txt"), "utf8");
    expect(text).not.toMatch(/half resolved/);
    expect(text, "a fresh rebase from the baseline").toMatch(/<{7}/);
    expect((await record()).rebaseInProgress.from).toBe(originHead(work, S1));
  });

  it("continue on a rebase that no longer matches the record says the resolution was discarded", async () => {
    const { step } = await conflictOnSliceOne();
    resolveIn(step);
    // The stopped rebase is gone: someone aborted it in the worktree.
    git(step.worktree, ["rebase", "--abort"]);

    const again = await cont();

    expect(again.kind, again.message).toBe("conflict");
    expect(again.message).toMatch(/no longer matches the run record/);
    expect(again.message).toMatch(/resolution was discarded/);
    expect(again.message).toContain(`restacking ${S1} onto ${FEATURE} conflicts`);
    expect((await record()).resolved).toEqual([]);
  });

  it("continue with no conflict of this run left runs next and says so", async () => {
    gitlab.setPipeline(11, heads.s1, "running");
    expect((await run()).kind).toBe("wait");

    const step = await cont();

    expect(step.kind).toBe("wait");
    expect(step.message).toContain("the run record has no rebase in progress");
  });

  it("continue refuses an edit outside the conflicted files", async () => {
    const { step, s1 } = await conflictOnSliceOne();
    resolveIn(step);
    writeFileSync(join(step.worktree, "f.txt"), "edited on the way past\n");
    writeFileSync(join(step.worktree, "new.txt"), "a new file\n");

    const again = await cont();

    expect(again.kind, again.message).toBe("conflict");
    expect(again.message).toContain("f.txt, new.txt");
    expect(again.message).not.toContain("a.txt");
    expect(rebasing(step.worktree), "still in progress").toBe(true);
    expect(originHead(work, S1), "nothing pushed").toBe(s1);
    expect((await record()).resolved).toEqual([]);
  });

  it("continue refuses a staged edit outside the conflicted files", async () => {
    const { step, s1 } = await conflictOnSliceOne();
    resolveIn(step);
    writeFileSync(join(step.worktree, "f.txt"), "edited and staged on the way past\n");
    writeFileSync(join(step.worktree, "new.txt"), "a new staged file\n");
    sh(step.worktree, ["add", "f.txt", "new.txt"]);

    const again = await cont();

    expect(again.kind, again.message).toBe("conflict");
    expect(again.message).toContain("f.txt, new.txt");
    expect(again.message).not.toContain("a.txt");
    expect(rebasing(step.worktree), "still in progress").toBe(true);
    expect(originHead(work, S1), "nothing pushed").toBe(s1);
    expect((await record()).resolved).toEqual([]);
  });

  it("a second conflict in the same restack is left for resolving too", async () => {
    commit(work, S1, { "a.txt": withLine(5, "slice five") }, "s1: a five");
    const s1 = commit(work, S1, { "a.txt": withLine(5, "slice five", withLines9()) }, "s1: a9");
    commit(work, "main", { "a.txt": withLine(5, "main five", withLines9("main nine")) }, "main");
    const first = await run();
    expect(first.kind, first.message).toBe("conflict");
    writeFileSync(join(first.worktree, "a.txt"), withLine(5, "main five, slice five", main9()));

    const second = await cont("first stop");

    expect(second.kind, second.message).toBe("conflict");
    expect(second.message).toContain("conflicts again");
    writeFileSync(
      join(second.worktree, "a.txt"),
      withLine(5, "main five, slice five", withLines9("main nine, slice nine")),
    );
    const after = await cont("second stop");

    expect([after.kind, after.iid], after.message).toEqual(["wait", 11]);
    expect(originHead(work, S1)).not.toBe(s1);
    const data = await record();
    expect(data.resolved.map((r: { note: string }) => r.note)).toEqual([
      "first stop",
      "second stop",
    ]);
    expect(await notesOn(11)).toEqual(
      expect.arrayContaining([
        "merge-stack resolved a conflict in a.txt: first stop",
        "merge-stack resolved a conflict in a.txt: second stop",
      ]),
    );
  });
});

/** Twenty lines with line 9 replaced. */
const withLines9 = (nine = "slice nine") => withLine(9, nine).trimEnd().split("\n");
const main9 = () => withLines9("main nine");

/**
 * Slice 3 edits line 7 of a.txt; !11 is merged before the run and !12 is waited on, then gains a
 * commit on that line (`asRunFix`: one the run recorded as its own fix, else the operator's).
 */
async function lineSevenAfterAMerge({ asRunFix }: { asRunFix: boolean }) {
  commit(work, S3, { "a.txt": withLine(7, "slice three") }, "slice 3: a");
  gitlab.setPipeline(11, heads.s1, "success");
  gitlab.setPipeline(12, heads.s2, "running");
  await gitlab.merge(11, { sha: heads.s1, squash: true });
  const waiting = await run();
  expect([waiting.kind, waiting.iid], waiting.message).toEqual(["wait", 12]);

  const fix = commit(work, S2, { "a.txt": withLine(7, "fixed") }, "fix: a");
  if (asRunFix) {
    await editRecord((data) => {
      data.pushed[S2] = fix;
      data.fixes.push({ iid: 12, sha: fix, summary: "a.txt line 7" });
    });
  }
  gitlab.setPipeline(12, fix, "success");
  return run();
}

describe("a conflict after a merge", () => {
  it("is still a fault when nothing the run fixed is below it", async () => {
    const step = await lineSevenAfterAMerge({ asRunFix: false });

    expect(step.kind).toBe("handover");
    expect(step.message).toContain(S3);
    expect(step.message).toContain("not a squash conflict");
    expect((await record()).rebaseInProgress).toBeNull();
  });

  it("after a fix on the slice below is left for resolving", async () => {
    const s3 = originHead(work, S3);

    const step = await lineSevenAfterAMerge({ asRunFix: true });

    expect(step.kind, step.message).toBe("conflict");
    expect([step.branch, step.iid, step.files]).toEqual([S3, 13, ["a.txt"]]);
    expect(rebasing(step.worktree)).toBe(true);
    writeFileSync(join(step.worktree, "a.txt"), withLine(7, "fixed, three"));

    const after = await cont();

    expect([after.kind, after.iid], after.message).toEqual(["wait", 13]);
    expect(originHead(work, S3)).not.toBe(s3);
    expect((await record()).resolved.map((r: { branch: string }) => r.branch)).toEqual([S3]);
    expect(world.mrs.find((m) => m.iid === 13)?.target_branch).toBe(FEATURE);
  });
});

describe("a conflict after a fix two slices below", () => {
  it("names that fix as the likely cause", async () => {
    // A fourth slice !15 on slice 3, editing line 7 of a.txt.
    const S4 = "feat/x-slice-4";
    branchFrom(work, S4, `origin/${S3}`);
    commit(work, S4, { "a.txt": withLine(7, "slice four") }, "slice 4: a");
    const umbrella = world.mrs.find((m) => m.iid === 10)!;
    umbrella.description = umbrella.description!.replace(
      "| 3 | third | !13 |",
      "| 3 | third | !13 |\n| 4 | fourth | !15 |",
    );
    world.mrs.push({ iid: 15, source_branch: S4, target_branch: S3, state: "opened" });
    // !11 merged before the run; the run fixes !12 on that line, then merges !12 and !13.
    gitlab.setPipeline(11, heads.s1, "success");
    await gitlab.merge(11, { sha: heads.s1, squash: true });
    const restacked = await run();
    expect([restacked.kind, restacked.iid], restacked.message).toEqual(["wait", 12]);
    gitlab.setPipeline(12, restacked.sha, "failed");
    const red = await run();
    expect([red.kind, red.iid], red.message).toEqual(["red", 12]);
    writeFileSync(join(red.worktree, "a.txt"), withLine(7, "fixed"));
    sh(red.worktree, ["add", "-A"]);
    sh(red.worktree, ["commit", "--quiet", "-m", "fix(merge-stack): a.txt line 7 — fixed it"]);
    const waiting = await recordFix(ctx, { iid: 12, summary: "a.txt line 7" });
    expect(waiting.kind, waiting.message).toBe("wait");

    const step = await drive();

    expect(step.kind, step.message).toBe("handover");
    expect(step.message).toContain(S4);
    expect(step.message).toContain(`!12 (${waiting.sha.slice(0, 8)})`);
    expect(step.message).toContain("likely cause");
    expect(step.message).not.toContain("not a squash conflict");
  });
});

describe("the feature branch's rebase onto a moved base", () => {
  /** Slice 1 edits line 5 of a.txt; the base edits it too the moment slice 3 merges. */
  async function conflictOnEntry() {
    commit(work, S1, { "a.txt": withLine(5, "slice five") }, "s1: a");
    gitlab.onMerge(13, () => {
      commit(work, "main", { "a.txt": withLine(5, "main five") }, "main: a");
    });
    const step = await drive();
    expect(step.kind, step.message).toBe("conflict");
    return step;
  }

  it("is left for resolving, and continue settles the umbrella on the resolved head", async () => {
    const step = await conflictOnEntry();
    expect([step.branch, step.iid, step.files]).toEqual([FEATURE, 10, ["a.txt"]]);
    const before = originHead(work, FEATURE);
    writeFileSync(join(step.worktree, "a.txt"), withLine(5, "main five, slice five"));

    const after = await cont();

    expect([after.kind, after.iid], after.message).toEqual(["wait", 10]);
    const head = originHead(work, FEATURE);
    expect(head).not.toBe(before);
    expect(after.sha).toBe(head);
    const { umbrella, resolved } = await record();
    expect(umbrella).toMatchObject({ F: head, B: originHead(work, "main"), rebased: true });
    expect(umbrella.conflict).toBeUndefined();
    expect(resolved.map((r: { branch: string }) => r.branch)).toEqual([FEATURE]);
    expect(await notesOn(10)).toContain(`merge-stack resolved a conflict in a.txt: ${NOTE}`);

    gitlab.setPipeline(10, head, "success");
    const done = await run();
    expect(done.kind, done.message).toBe("done");
  });

  it("a stale rebase on entry is started again on the next run", async () => {
    const step = await conflictOnEntry();

    const again = await run();

    expect([again.kind, again.branch], again.message).toEqual(["conflict", FEATURE]);
    expect(readFileSync(join(step.worktree, "a.txt"), "utf8")).toMatch(/<{7}/);
  });
});

/**
 * Slice 2 and `main` both edit line 5 of a.txt; the step-1 conflict on slice 2 is resolved, then
 * slice 1's pipeline goes red and the run fixes it with `fix` (files to commit on slice 1).
 * Returns `next`'s step after the fix: step 1 runs again and restacks slice 2 onto the fix.
 */
async function restackResolvedSliceTwo(fix: Record<string, string>) {
  commit(work, S2, { "a.txt": withLine(5, "slice two five") }, "s2: a");
  commit(work, "main", { "a.txt": withLine(5, "main five") }, "main: a");
  const step = await run();
  expect([step.kind, step.branch], step.message).toEqual(["conflict", S2]);
  writeFileSync(join(step.worktree, "a.txt"), withLine(5, "main five, slice two five"));
  const waiting = await cont();
  expect([waiting.kind, waiting.iid], waiting.message).toEqual(["wait", 11]);
  gitlab.setPipeline(11, waiting.sha, "failed");
  const red = await run();
  expect([red.kind, red.iid], red.message).toEqual(["red", 11]);
  for (const [path, text] of Object.entries(fix)) writeFileSync(join(red.worktree, path), text);
  sh(red.worktree, ["add", "-A"]);
  sh(red.worktree, ["commit", "--quiet", "-m", "fix(merge-stack): slice 1 — repaired"]);
  const fixed = await recordFix(ctx, { iid: 11, summary: "repaired s1" });
  expect(fixed.kind, fixed.message).toBe("wait");
  return run();
}

describe("a resolved slice restacked again", () => {
  it("still matches its resolved change", async () => {
    const step = await restackResolvedSliceTwo({ "s1.txt": "s1 fixed\n" });

    expect([step.kind, step.iid], step.message).toEqual(["wait", 11]);
    expect(git(work, ["show", `${originHead(work, S2)}:a.txt`]).stdout).toBe(
      withLine(5, "main five, slice two five"),
    );
  });

  it("that loses work is a fault", async () => {
    // The fix adds slice 2's b2.txt itself: slice 2's commit for it drops out.
    const step = await restackResolvedSliceTwo({ "b2.txt": "b2\n" });

    expect(step.kind, step.message).toBe("handover");
    expect(step.message).toContain(`${S2}'s own change is not the same`);
  });
});
