// scripts/__tests__/merge-stack/cli.test.ts — the merge-stack CLI against the fake GitLab server.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
