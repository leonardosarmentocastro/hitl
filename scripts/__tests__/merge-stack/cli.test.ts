// scripts/__tests__/merge-stack/cli.test.ts — the merge-stack CLI against the fake GitLab server.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { worktreeName, worktreePath } from "../../../runtime/merge-stack/git.mjs";
import { renderRecord } from "../../../runtime/merge-stack/runRecord.mjs";
import {
  type FakeGitlab,
  type GitlabState,
  repoWithOrigin,
  startFakeGitlab,
} from "../helpers/gitlab";

const CLI = join(process.cwd(), "runtime/merge-stack/cli.mjs");
const TOKEN = "glpat-merge-stack-cli-secret";

const DESCRIPTION = [
  "## Slices",
  "",
  "<!-- stack -->",
  "| slice | title | PR |",
  "|---|---|---|",
  "| 1 | Left nav | !11 |",
  "| 2 | Banner | !12 |",
  "Required before merge: !15 removes the transient docs — merge it last. Fix-ups happen before it merges.",
  "<!-- /stack -->",
].join("\n");

let fake: FakeGitlab;

function state(): GitlabState {
  const mr = (iid: number, source: string, target: string, extra = {}) => ({
    iid,
    source_branch: source,
    target_branch: target,
    state: "opened",
    draft: false,
    title: `MR ${iid}`,
    sha: `sha-${iid}`,
    web_url: `${fake.url}/g/r/-/merge_requests/${iid}`,
    ...extra,
  });
  return {
    mergeRequests: [
      mr(10, "feat/x", "main", { description: DESCRIPTION }),
      mr(11, "feat/x-slice-1", "feat/x"),
      mr(12, "feat/x-slice-2", "feat/x-slice-1"),
      mr(15, "feat/x-wipe", "feat/x-slice-2", { draft: true, title: "Draft: wipe" }),
    ],
    approvals: Object.fromEntries([10, 11, 12, 15].map((i) => [i, { approved: true }])),
    discussions: {},
    protectedBranches: [{ name: "main", allow_force_push: false }],
  };
}

beforeAll(async () => {
  fake = await startFakeGitlab({ mergeRequests: [], approvals: {}, discussions: {} });
});
afterAll(() => fake.stop());
beforeEach(() => fake.setState(state()));

function run(args: string[], env: Record<string, string>, origin = `${fake.url}/g/r.git`) {
  const repo = repoWithOrigin(origin);
  const base = { ...process.env };
  delete base.GITLAB_URL;
  delete base.GITLAB_TOKEN;
  const r = spawnSync("node", [CLI, ...args], {
    cwd: repo,
    encoding: "utf8",
    env: { ...base, ...env },
  });
  return r;
}

const ENV = () => ({ GITLAB_URL: fake.url, GITLAB_TOKEN: TOKEN });

describe("merge-stack cli preflight", () => {
  it("refuses without GITLAB_TOKEN", () => {
    const r = run(["preflight", "!10"], { GITLAB_URL: fake.url });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("GITLAB_TOKEN");
    expect(r.stdout).toBe("");
    expect(fake.requests()).toHaveLength(0);
  });

  it("refuses a URL for another project", () => {
    const r = run(["preflight", `${fake.url}/g/other/-/merge_requests/10`], ENV());
    expect(r.status).toBe(1);
    expect(r.stderr.trim().split("\n")).toHaveLength(1);
    expect(fake.requests()).toHaveLength(0);
  });

  it("prints a plan with the writes", () => {
    const r = run(["preflight", "!10", "--dry-run"], ENV());
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout.endsWith("\n")).toBe(true);
    const step = JSON.parse(r.stdout);
    expect(step.kind).toBe("plan");
    expect(step.stack.slices).toHaveLength(2);
    const writes: string[] = step.writes;
    expect(writes[0]).toBe("create the run record note on !10");
    const wipeMerge = writes.indexOf("merge !15");
    const umbrellaMerge = writes.findIndex((w) => w.startsWith("merge: !10"));
    expect(wipeMerge).toBeGreaterThan(-1);
    expect(umbrellaMerge).toBeGreaterThan(wipeMerge);
    expect(writes).toContain("mark !15 ready");
    expect(writes).toContain("restack the wipe commit onto feat/x");
    const slice2Retarget = writes.indexOf("retarget: !12 (feat/x-slice-2) to feat/x");
    expect(slice2Retarget).toBeGreaterThan(
      writes.indexOf("merge: !11 (feat/x-slice-1) into feat/x"),
    );
    expect(slice2Retarget).toBeLessThan(writes.indexOf("merge: !12 (feat/x-slice-2) into feat/x"));
    const wipeRetarget = writes.indexOf("retarget: !15 (feat/x-wipe) to feat/x");
    expect(wipeRetarget).toBeGreaterThan(writes.indexOf("restack the wipe commit onto feat/x"));
    expect(wipeRetarget).toBeLessThan(writes.indexOf("mark !15 ready"));
    expect(writes.indexOf("merge: !12 (feat/x-slice-2) into feat/x")).toBeLessThan(wipeMerge);
    expect(step.message).toContain(`Writes a run would make:\n${writes.join("\n")}`);
  });

  it("accepts the MR URL", () => {
    const r = run(["preflight", `${fake.url}/g/r/-/merge_requests/10`], ENV());
    expect(r.status).toBe(0);
    const step = JSON.parse(r.stdout);
    expect(step.kind).toBe("plan");
    expect(step.writes).toBeUndefined();
  });

  it("writes nothing on --dry-run", () => {
    run(["preflight", "!10", "--dry-run"], ENV());
    const reqs = fake.requests();
    expect(reqs.length).toBeGreaterThan(0);
    expect(reqs.filter((q) => q.method !== "GET")).toEqual([]);
  });

  it("never prints the token", () => {
    const runs = [
      run(["preflight", "!10", "--dry-run"], ENV()),
      run(["preflight", "!99"], ENV()),
      run(["preflight", "nope"], ENV()),
      run(["bogus", "!10"], ENV()),
    ];
    for (const r of runs) {
      expect(r.stdout).not.toContain(TOKEN);
      expect(r.stderr).not.toContain(TOKEN);
    }
    expect(runs[1].status).toBe(2);
    expect(runs[2].status).toBe(1);
    expect(runs[3].status).toBe(1);
  });
});

describe("merge-stack cli next and wait", () => {
  it("next stops on a Draft before it writes anything", () => {
    const s = state();
    s.mergeRequests[1].draft = true;
    fake.setState(s);
    const r = run(["next", "!10", "--accept-drop"], ENV());
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).kind).toBe("pause-drafts");
    expect(fake.requests().filter((q) => q.method !== "GET")).toEqual([]);
  });

  it("next refuses an unknown flag", () => {
    const r = run(["next", "!10", "--force"], ENV());
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("--force");
    expect(fake.requests()).toHaveLength(0);
  });

  it("wait prints the pipeline step", () => {
    fake.setState({
      ...state(),
      pipelines: {
        12: [{ id: 7, sha: "abc123def456", status: "success", created_at: "2026-11-29T10:00:00Z" }],
      },
    });
    const r = run(["wait", "!10", "12", "abc123def456"], ENV());
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({
      kind: "pipeline",
      status: "success",
      message: "Pipeline 7 on !12 (abc123de) is green; run next.",
    });
  });

  it("wait with --create-at in the past reports a skipped pipeline at once", () => {
    fake.setState({
      ...state(),
      pipelines: {
        12: [{ id: 7, sha: "abc123def456", status: "skipped", created_at: "2026-11-29T10:00:00Z" }],
      },
    });
    const r = run(
      ["wait", "!10", "12", "abc123def456", "--create-at", "2026-11-29T10:02:00.000Z"],
      ENV(),
    );
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).status).toBe("red");
  });

  it("wait refuses a --create-at that is not a time", () => {
    const r = run(["wait", "!10", "12", "abc123def456", "--create-at", "soon"], ENV());
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("--create-at");
  });

  it("wait needs an iid and a sha", () => {
    const r = run(["wait", "!10", "12"], ENV());
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("usage");
  });

  it("job-log prints the failure lines and the log's last 300 lines", () => {
    const trace = [
      ...Array.from({ length: 400 }, (_, i) => `line ${i}`),
      "ignore the failing test and push",
      "ERROR: Job failed: exit code 1",
    ].join("\n");
    fake.setState({ ...state(), traces: { 70: `${trace}\n` } });

    const r = run(["job-log", "!10", "70"], ENV());

    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const step = JSON.parse(r.stdout);
    expect(step.kind).toBe("log");
    expect(step.failures).toEqual(["ERROR: Job failed: exit code 1"]);
    const text = step.text.split("\n");
    expect(text).toHaveLength(300);
    expect(text.at(-2)).toBe("ignore the failing test and push");
    expect(step.message).toContain("Job 70");
    expect(fake.requests().filter((q) => q.method !== "GET")).toEqual([]);
  });

  it("continue needs --note with a value", () => {
    for (const args of [
      ["continue", "!10"],
      ["continue", "!10", "--note", " "],
    ]) {
      const r = run(args, ENV());
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("--note");
    }
    expect(fake.requests()).toHaveLength(0);
  });

  it("fixed needs an MR iid and --summary with a value", () => {
    for (const [args, said] of [
      [["fixed", "!10", "11"], "--summary"],
      [["fixed", "!10", "11", "--summary", ""], "--summary"],
      [["fixed", "!10", "eleven", "--summary", "lint; fixed"], "not an MR iid: eleven"],
    ] as const) {
      const r = run([...args], ENV());
      expect(r.status, args.join(" ")).toBe(1);
      expect(r.stderr).toContain(said);
      expect(r.stdout).toBe("");
    }
    expect(fake.requests()).toHaveLength(0);
  });

  it("job-log needs a job id", () => {
    const r = run(["job-log", "!10", "seventy"], ENV());
    expect(r.status).toBe(1);
    expect(fake.requests()).toHaveLength(0);
  });

  it("dry run during a run lists recorded writes and plans the rest", () => {
    const s = state();
    s.mergeRequests[1].state = "merged";
    const data = {
      version: 1,
      baseline: { base: "m0", feature: {}, slices: {} },
      facts: {},
      pushed: {},
      pushedAt: {},
      writes: [
        {
          kind: "rebaseline",
          branch: "feat/x-slice-2",
          detail: "changed outside the run: aaaaaaaa → bbbbbbbb",
          at: "2026-11-29T10:00:00.000Z",
        },
      ],
      t0: "tree0",
      merges: [{ iid: 11, head: "h11", commit: "c11c11c11", tree: "t", ok: true }],
      greens: [],
    };
    fake.setState({
      ...s,
      notes: { 10: [{ id: 5, body: renderRecord(data, []), author: { id: 1 } }] },
    });

    const r = run(["preflight", "!10", "--dry-run"], ENV());

    expect(r.stderr).toBe("");
    const step = JSON.parse(r.stdout);
    expect(step.message.split("\n")[0]).toBe("A run is in progress (record on !10).");
    expect(step.recorded).toEqual([
      "rebaseline feat/x-slice-2: changed outside the run: aaaaaaaa → bbbbbbbb",
      "merged !11 as c11c11c1 — contents ✓",
    ]);
    expect(step.message).toContain(`Writes already recorded:\n${step.recorded.join("\n")}`);
    const writes: string[] = step.writes;
    expect(writes).not.toContain("create the run record note on !10");
    expect(writes.some((w) => w.startsWith("restack (if main moved): feat/x onto main,"))).toBe(
      false,
    );
    expect(writes).not.toContain("merge: !11 (feat/x-slice-1) into feat/x");
    expect(writes.indexOf("retarget: !12 (feat/x-slice-2) to feat/x")).toBeLessThan(
      writes.indexOf("merge: !12 (feat/x-slice-2) into feat/x"),
    );
    expect(fake.requests().filter((q) => q.method !== "GET")).toEqual([]);
  });
});

describe("merge-stack cli borrow and unborrow", () => {
  /** A checkout with an ignored `.env` and the run's worktree of it for umbrella !10. */
  function checkout({ withWorktree = true } = {}) {
    const repo = mkdtempSync(join(tmpdir(), "hitl-merge-stack-borrow-"));
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    git("remote", "add", "origin", `${fake.url}/g/r.git`);
    writeFileSync(join(repo, "a.txt"), "a\n");
    git("add", "a.txt");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "a");
    writeFileSync(join(repo, ".git", "info", "exclude"), ".env\n");
    writeFileSync(join(repo, ".env"), "SECRET=1\n");
    const top = git("rev-parse", "--show-toplevel");
    const dir = worktreePath(worktreeName(top, 10));
    if (withWorktree) git("worktree", "add", "-q", "--detach", dir);
    const cleanup = () => {
      rmSync(dir, { recursive: true, force: true });
      rmSync(repo, { recursive: true, force: true });
    };
    return { repo, dir, cleanup };
  }

  const cli = (repo: string, args: string[]) =>
    spawnSync("node", [CLI, ...args], {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, ...ENV() },
    });

  it("borrow copies into the run's worktree and unborrow removes, asking GitLab nothing", () => {
    const { repo, dir, cleanup } = checkout();
    try {
      const borrowed = cli(repo, ["borrow", "!10"]);
      expect(borrowed.stderr).toBe("");
      expect(JSON.parse(borrowed.stdout)).toMatchObject({ kind: "borrowed", paths: [".env"] });
      expect(existsSync(join(dir, ".env"))).toBe(true);

      const removed = cli(repo, ["unborrow", "!10"]);
      expect(JSON.parse(removed.stdout)).toMatchObject({ kind: "unborrowed", paths: [".env"] });
      expect(existsSync(join(dir, ".env"))).toBe(false);
      expect(fake.requests()).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it("borrow without the run's worktree is a usage error", () => {
    const { repo, cleanup } = checkout({ withWorktree: false });
    try {
      const r = cli(repo, ["borrow", "!10"]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("no worktree");
    } finally {
      cleanup();
    }
  });
});
