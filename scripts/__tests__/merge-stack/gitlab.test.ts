// scripts/__tests__/merge-stack/gitlab.test.ts — the merge-stack GitLab client and its target.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createGitlab, parseTarget } from "../../../runtime/merge-stack/gitlab.mjs";
import { type FakeGitlab, type GitlabState, startFakeGitlab } from "../helpers/gitlab";

const TOKEN = "glpat-merge-stack-secret";
const ORIGIN = "git@gitlab.example:g/r.git";
const ENV = { GITLAB_URL: "https://gitlab.example" };

describe("parseTarget", () => {
  it("accepts !N, the project coming from origin", () => {
    expect(parseTarget("!12", ORIGIN, ENV)).toEqual({
      apiBase: "https://gitlab.example",
      project: "g%2Fr",
      webBase: "https://gitlab.example/g/r",
      iid: 12,
    });
  });

  it("accepts an MR URL of the origin project", () => {
    expect(parseTarget("https://gitlab.example/g/r/-/merge_requests/12", ORIGIN, ENV)).toEqual({
      apiBase: "https://gitlab.example",
      project: "g%2Fr",
      webBase: "https://gitlab.example/g/r",
      iid: 12,
    });
  });

  for (const tab of ["diffs", "commits", "pipelines", "diffs/"])
    it(`accepts an MR URL copied from the ${tab} sub-tab`, () => {
      expect(
        parseTarget(`https://gitlab.example/g/r/-/merge_requests/12/${tab}`, ORIGIN, ENV),
      ).toMatchObject({ iid: 12 });
    });

  it("accepts an MR URL with a query or a fragment", () => {
    expect(
      parseTarget(
        "https://gitlab.example/g/r/-/merge_requests/12/diffs?view=inline#note_1",
        ORIGIN,
        ENV,
      ),
    ).toMatchObject({ iid: 12 });
  });

  it("refuses an MR URL whose sub-path is not one segment", () => {
    expect(
      parseTarget("https://gitlab.example/g/r/-/merge_requests/12/diffs/extra", ORIGIN, ENV),
    ).toHaveProperty("error");
  });

  it("refuses a URL for another project", () => {
    const r = parseTarget("https://gitlab.example/g/other/-/merge_requests/12", ORIGIN, ENV);
    expect(r).toHaveProperty("error");
    expect((r as { error: string }).error).toContain("g/other");
  });

  it("refuses a bare number", () => {
    expect(parseTarget("12", ORIGIN, ENV)).toHaveProperty("error");
  });

  it("refuses an origin that is not GitLab", () => {
    expect(parseTarget("!12", "git@github.com:g/r.git", ENV)).toHaveProperty("error");
  });
});

const BASE: GitlabState = {
  mergeRequests: [3, 5].map((iid) => ({
    iid,
    source_branch: `b${iid}`,
    target_branch: "main",
    state: "opened",
  })),
  approvals: {},
  discussions: {},
};

describe("createGitlab against the fake server", () => {
  let fake: FakeGitlab;
  beforeAll(async () => {
    fake = await startFakeGitlab(BASE);
  });
  afterAll(() => fake.stop());

  const client = () => createGitlab({ apiBase: fake.url, project: "g%2Fr", token: TOKEN });

  it("reads approval-rule state from approved", async () => {
    fake.setState({ ...BASE, approvals: { 5: { approved: true } } });
    expect(await client().getApprovals(5)).toEqual({ approved: true });
  });

  it("an MR that does not exist is null with allowMissing, the 404 allowed", async () => {
    fake.setState(BASE);
    expect(await client().getMr(99, { allowMissing: true })).toBeNull();
  });

  it("an unreadable project approval setting is null", async () => {
    fake.setState({ ...BASE, projectApprovals: "forbidden" });
    expect(await client().getProjectApprovals()).toBeNull();
  });

  it("a project approval setting the tier lacks (404) is null", async () => {
    fake.setState({ ...BASE, projectApprovals: "missing" });
    expect(await client().getProjectApprovals()).toBeNull();
  });

  it("maps the project facts", async () => {
    fake.setState({
      ...BASE,
      projectRecord: { squash_option: "always" },
      protectedBranches: [{ name: "main", allow_force_push: false }],
      projectApprovals: { reset_approvals_on_push: true },
      notes: { 3: [{ id: 9, body: "hello", system: false }] },
    });
    const gl = client();
    expect(await gl.getProject()).toEqual({ squashOption: "always" });
    expect(await gl.listProtectedBranches()).toEqual([{ name: "main", allowForcePush: false }]);
    expect(await gl.getProjectApprovals()).toEqual({ resetOnPush: true });
    expect(await gl.listNotes(3)).toEqual([{ id: 9, body: "hello" }]);
  });

  it("sends the token only in PRIVATE-TOKEN and never prints it", async () => {
    fake.setState(BASE);
    const out = vi.spyOn(process.stdout, "write");
    const err = vi.spyOn(process.stderr, "write");
    try {
      const gl = client();
      await gl.getMr(5);
      await gl.listMrs({ sourceBranch: "b5", state: "all" });
    } finally {
      const printed = [...out.mock.calls, ...err.mock.calls].map((c) => String(c[0])).join("");
      out.mockRestore();
      err.mockRestore();
      expect(printed).not.toContain(TOKEN);
    }
    const reqs = fake.requests();
    expect(reqs.length).toBeGreaterThan(0);
    for (const r of reqs) {
      expect(r.token).toBe(TOKEN);
      expect(JSON.stringify(r.query)).not.toContain(TOKEN);
      expect(r.path).not.toContain(TOKEN);
    }
    expect(reqs[1].query).toMatchObject({ source_branch: "b5", state: "all" });
  });
});
