// scripts/__tests__/merge-stack/restack.test.ts — the restack on the base and its checks, on
// real temporary repositories.
import { existsSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  closeWorktree,
  contains,
  fingerprint,
  forkPoint,
  git,
  openWorktree,
  treeOf,
} from "../../../runtime/merge-stack/git.mjs";
import { baseline, needsRestack, restackAll } from "../../../runtime/merge-stack/restack.mjs";
import { newRecord } from "../../../runtime/merge-stack/runRecord.mjs";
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
  S1,
  S2,
  S3,
  STACK,
  buildStack,
  declinePushes,
  moveMain,
  originHead,
} from "../helpers/merge-stack/stackRepo";

const FACTS = { squashOption: "default_on", protectedBranches: ["main"], resetOnPush: false };

let origin: Origin;
let work: string;
let dir: string | undefined;

beforeEach(() => {
  origin = makeOrigin();
  work = origin.work;
});

afterEach(() => {
  if (dir) closeWorktree(work, dir);
  dir = undefined;
  origin.cleanup();
});

const PARENT: Record<string, string> = { [FEATURE]: "main", [S1]: FEATURE, [S2]: S1, [S3]: S2 };

const open = () => {
  dir = openWorktree(work, basename(origin.root));
  return dir as string;
};

type Rec = any;

const start = (): Rec => {
  open();
  return newRecord(baseline(dir, STACK), FACTS);
};

const snapOf = (record: Rec, branch: string) =>
  branch === FEATURE ? record.baseline.feature : record.baseline.slices[branch];

/** Each branch's own change, measured on origin from its current fork point. */
function expectFingerprintsKept(record: Rec) {
  for (const [branch, parent] of Object.entries(PARENT)) {
    const head = originHead(work, branch);
    const parentHead = originHead(work, parent);
    expect(contains(work, parentHead, head), `${branch} is on ${parent}`).toBe(true);
    const fork = forkPoint(work, head, parentHead);
    expect(fingerprint(work, fork, head), `${branch}'s own change`).toBe(
      snapOf(record, branch).fingerprint,
    );
  }
}

describe("restack", () => {
  it("records head, fork, fingerprint and per-commit patch-ids for every branch", () => {
    const heads = buildStack(work);
    const record = start();
    const s2 = record.baseline.slices[S2];
    expect(s2.head).toBe(heads.s2);
    expect(s2.fork).toBe(heads.s1);
    expect(s2.patchIds).toHaveLength(2);
    expect(record.baseline.feature.patchIds).toHaveLength(2);
    expect(record.baseline.base).toBe(originHead(work, "main"));
  });

  it("restacks the whole stack onto main", async () => {
    buildStack(work);
    moveMain(work);
    const record = start();
    expect(needsRestack(dir, STACK)).toBe(true);

    const res = await restackAll(dir, STACK, record);

    expect(res.kind).toBe("ok");
    expect(res.pushed).toEqual([FEATURE, S1, S2, S3]);
    expectFingerprintsKept(record);
    expect(res.t0).toBe(treeOf(work, originHead(work, S3)));
  });

  it("a main edit next to a change passes", async () => {
    buildStack(work);
    commit(work, S1, { "a.txt": withLine(10, "slice ten") }, "slice 1: a");
    commit(work, S2, { "b3.txt": "b3\n" }, "slice 2: three");
    commit(work, S3, { "c2.txt": "c2\n" }, "slice 3: two");
    commit(work, "main", { "a.txt": withLine(8, "main eight") }, "main: a");
    const record = start();

    const res = await restackAll(dir, STACK, record);

    expect(res.kind).toBe("ok");
    expectFingerprintsKept(record);
  });

  it("handles a slice that branched before its parent's last commit", async () => {
    buildStack(work);
    const fix = commit(work, S1, { "s1-fix.txt": "fix\n" }, "slice 1: fix");
    moveMain(work);
    const record = start();

    const res = await restackAll(dir, STACK, record);

    expect(res.kind).toBe("ok");
    const s2 = originHead(work, S2);
    expect(git(work, ["show", `${s2}:s1-fix.txt`]).stdout).toBe("fix\n");
    expect(contains(work, fix, s2), "rebased, not merged").toBe(false);
    expectFingerprintsKept(record);
  });

  it("an interrupted restack resumes", async () => {
    buildStack(work);
    moveMain(work);
    const record = start();

    const first = await restackAll(dir, STACK, record, { stopAfter: 2 });
    expect(first.kind).not.toBe("ok");
    expect(Object.keys(record.pushed)).toEqual([FEATURE, S1]);

    closeWorktree(work, dir as string);
    open();
    const res = await restackAll(dir, STACK, record);

    expect(res.kind).toBe("ok");
    const subjects = (branch: string) =>
      sh(work, ["log", "--format=%s", `origin/main..${originHead(work, branch)}`])
        .split("\n")
        .filter((s) => s.startsWith("feature:"));
    expect(subjects(S2)).toHaveLength(subjects(FEATURE).length);
    expect(subjects(FEATURE)).toHaveLength(2);
    expectFingerprintsKept(record);
    expect(record.writes).toEqual([]);
  });

  it("a conflict is reported and aborted", async () => {
    buildStack(work);
    commit(work, S1, { "a.txt": withLine(5, "slice five") }, "slice 1: a");
    commit(work, "main", { "a.txt": withLine(5, "main five") }, "main: a");
    const record = start();
    const s1 = originHead(work, S1);

    const res = await restackAll(dir, STACK, record);

    expect({ kind: res.kind, branch: res.branch, files: res.files }).toEqual({
      kind: "conflict",
      branch: S1,
      files: ["a.txt"],
    });
    expect([res.from, res.onto]).toEqual([s1, originHead(work, FEATURE)]);
    const rebaseDir = git(dir as string, ["rev-parse", "--git-path", "rebase-merge"]);
    expect(existsSync(resolve(dir as string, rebaseDir.stdout.trim()))).toBe(false);
    expect(originHead(work, S1), "nothing pushed for slice 1").toBe(s1);
  });

  it("a dropped commit fails the fingerprint", async () => {
    const heads = buildStack(work);
    moveMain(work);
    const record = start();
    record.baseline.slices[S2].fork = heads.s2first;

    const res = await restackAll(dir, STACK, record);

    expect(res.kind).toBe("fault");
    expect(res.branch).toBe(S2);
    expect(originHead(work, S2)).toBe(heads.s2);
    expect(originHead(work, S3)).toBe(heads.s3);
    expect(Object.keys(record.pushed)).toEqual([FEATURE, S1]);
  });

  it("a moved branch is a lease refusal", async () => {
    const heads = buildStack(work);
    moveMain(work);
    const record = start();
    let theirs = "";
    const beforePush = (branch: string) => {
      if (branch === S3) theirs = commit(work, S3, { "d.txt": "d\n" }, "theirs");
    };

    const res = await restackAll(dir, STACK, record, { beforePush });

    expect(res).toEqual({ kind: "lease", branch: S3 });
    expect(theirs).not.toBe(heads.s3);
    expect(originHead(work, S3), "their push is kept").toBe(theirs);
  });

  it("a push the remote declines is a refusal, not a lease", async () => {
    buildStack(work);
    moveMain(work);
    const record = start();
    declinePushes(origin.bare, "GL-HOOK-ERR: push rule: commit message must match");

    const res = await restackAll(dir, STACK, record);

    expect(res.kind).toBe("refused");
    expect(res.branch).toBe(FEATURE);
    expect(res.detail).toContain("declined");
    expect(res.detail).toContain("push rule: commit message must match");
  });

  it("needsRestack is false on an already-restacked stack", async () => {
    buildStack(work);
    expect(needsRestack(open(), STACK)).toBe(false);

    moveMain(work);
    closeWorktree(work, dir as string);
    const record = start();
    expect(needsRestack(dir, STACK)).toBe(true);
    expect((await restackAll(dir, STACK, record)).kind).toBe("ok");
    expect(needsRestack(dir, STACK)).toBe(false);
  });

  it("an operator push that keeps every commit re-baselines with a rebaseline write", async () => {
    const heads = buildStack(work);
    const record = start();
    const fixed = commit(work, S1, { "s1.txt": "s1 fixed\n" }, "slice 1: fix");
    git(dir as string, ["fetch", "--quiet", "origin"]);

    const res = await restackAll(dir, STACK, record, {
      now: () => Date.parse("2026-11-29T10:00:00Z"),
    });

    expect(res.kind).toBe("ok");
    expect(record.baseline.slices[S1].head).toBe(fixed);
    expect(record.writes).toEqual([
      {
        kind: "rebaseline",
        branch: S1,
        detail: `changed outside the run: ${heads.s1.slice(0, 8)} → ${fixed.slice(0, 8)}`,
        at: "2026-11-29T10:00:00.000Z",
      },
    ]);
    expectFingerprintsKept(record);
  });

  it("an operator push that drops a commit is reported as dropped", async () => {
    const heads = buildStack(work);
    const record = start();
    branchFrom(work, S2, heads.s2first);
    git(dir as string, ["fetch", "--quiet", "origin"]);

    const res = await restackAll(dir, STACK, record);

    expect(res).toEqual({
      kind: "dropped",
      branch: S2,
      commits: [{ sha: heads.s2, subject: "slice 2: two" }],
    });
    expect(record.baseline.slices[S2].head, "not re-baselined").toBe(heads.s2);
    expect(record.writes).toEqual([]);
  });

  it("a dropped commit that renamed a file is named", async () => {
    const heads = buildStack(work);
    const renamed = commit(work, S2, { "b2.txt": null, "b3.txt": "b2\n" }, "slice 2: rename");
    branchFrom(work, S3, renamed);
    commit(work, S3, { "c.txt": "c\n" }, "slice 3");
    const record = start();
    branchFrom(work, S2, heads.s2);
    git(dir as string, ["fetch", "--quiet", "origin"]);

    const res = await restackAll(dir, STACK, record);

    expect(res).toEqual({
      kind: "dropped",
      branch: S2,
      commits: [{ sha: renamed, subject: "slice 2: rename" }],
    });
  });

  it("acceptDrop re-baselines and records the commits", async () => {
    // The operator rebuilt slice 1 by hand as one commit, resolving a conflict with main.
    const heads = buildStack(work);
    commit(work, S1, { "a.txt": withLine(5, "slice five") }, "slice 1: a");
    commit(work, "main", { "a.txt": withLine(5, "main five") }, "main: a");
    const record = start();
    const before = originHead(work, S1);
    const old = record.baseline.slices[S1];
    expect((await restackAll(dir, STACK, record)).kind).toBe("conflict");

    sh(work, ["fetch", "--quiet", "origin"]);
    sh(work, ["checkout", "--quiet", "-B", S1, `origin/${FEATURE}`]);
    sh(work, ["checkout", heads.s1, "--", "s1.txt"]);
    writeFileSync(join(work, "a.txt"), withLine(5, "main five, slice five"));
    sh(work, ["add", "-A"]);
    sh(work, ["commit", "--quiet", "-m", "slice 1, a.txt resolved"]);
    sh(work, ["push", "--quiet", "--force", "origin", `${S1}:refs/heads/${S1}`]);
    const resolved = originHead(work, S1);

    const refused = await restackAll(dir, STACK, record);
    expect(refused.kind).toBe("dropped");
    expect(refused.commits.map((c: { subject: string }) => c.subject)).toEqual([
      "slice 1",
      "slice 1: a",
    ]);

    const res = await restackAll(dir, STACK, record, { acceptDrop: true });

    expect(res.kind).toBe("ok");
    expect(record.baseline.slices[S1].head).toBe(resolved);
    expect(record.baseline.slices[S1].patchIds).not.toEqual(old.patchIds);
    expect(record.writes).toHaveLength(1);
    expect(record.writes[0]).toMatchObject({ kind: "accept-drop", branch: S1 });
    expect(record.writes[0].detail).toContain(`${before.slice(0, 8)} slice 1: a`);
    expect(record.writes[0].detail).toContain(`${heads.s1.slice(0, 8)} slice 1`);
    expectFingerprintsKept(record);
  });

  it("a parent that changes twice is restacked from the last fork", async () => {
    buildStack(work);
    const record = start();
    for (const text of ["first", "second"]) {
      // The run's own commit on slice 1: not a change outside the run.
      record.pushed[S1] = commit(work, S1, { "s1.txt": `${text}\n` }, text);
      sh(dir as string, ["fetch", "--quiet", "origin"]);

      const res = await restackAll(dir, STACK, record);

      expect(res.kind, res.detail ?? res.files?.join(", ")).toBe("ok");
      expect(record.baseline.slices[S2].fork).toBe(originHead(work, S1));
    }
    for (const [branch, parent] of [
      [S2, S1],
      [S3, S2],
    ]) {
      const head = originHead(work, branch);
      const fork = forkPoint(work, head, originHead(work, parent));
      expect(fork, `${branch} is on ${parent}`).toBe(originHead(work, parent));
      expect(fingerprint(work, fork, head)).toBe(snapOf(record, branch).fingerprint);
    }
  });
});
