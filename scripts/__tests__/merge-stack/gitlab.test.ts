// scripts/__tests__/merge-stack/gitlab.test.ts — the merge-stack GitLab client and its target.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createGitlab, parseTarget } from "../../../runtime/merge-stack/gitlab.mjs";
import { type FakeGitlab, type GitlabState, startFakeGitlab } from "../helpers/gitlab";
import { commit, makeOrigin, sh } from "../helpers/merge-stack/gitFixture";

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
      notes: { 3: [{ id: 9, body: "hello", system: false, author: { id: 7, username: "u" } }] },
      user: { id: 7, username: "u" },
    });
    const gl = client();
    expect(await gl.getProject()).toEqual({ squashOption: "always" });
    expect(await gl.listProtectedBranches()).toEqual([{ name: "main", allowForcePush: false }]);
    expect(await gl.getProjectApprovals()).toEqual({ resetOnPush: true });
    expect(await gl.listNotes(3)).toEqual([{ id: 9, body: "hello", authorId: 7 }]);
    expect(await gl.getUser()).toEqual({ id: 7 });
    expect(fake.requests().some((r) => r.method === "GET" && r.path === "/api/v4/user")).toBe(true);
  });

  it("merge sends sha and squash in the body", async () => {
    fake.setState(BASE);
    const res = await client().merge(5, { sha: "abc", squash: true });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ iid: 5, state: "merged" });
    const put = fake.requests().find((r) => r.method === "PUT");
    expect(put?.path).toBe("/api/v4/projects/g%2Fr/merge_requests/5/merge");
    expect(put?.body).toEqual({ sha: "abc", squash: true });
  });

  it("a refused merge comes back with its status and GitLab's message", async () => {
    for (const status of [405, 406, 409, 422]) {
      fake.setState({ ...BASE, mergeScript: { 5: [{ status, message: `refused ${status}` }] } });
      const res = await client().merge(5, { sha: "abc", squash: true });
      expect(res.status).toBe(status);
      expect(res.json).toEqual({ message: `refused ${status}` });
    }
  });

  it("merge squashes the source onto the target of a configured bare repo", async () => {
    const origin = makeOrigin();
    try {
      const head = commit(origin.work, "b5", { "five.txt": "5\n" }, "five");
      fake.setState({ ...BASE, bare: origin.bare });
      const res = await client().merge(5, { sha: head, squash: true });
      expect(res.status).toBe(200);
      const main = sh(origin.work, ["ls-remote", "origin", "refs/heads/main"]).split("\t")[0];
      expect(sh(origin.bare, ["rev-parse", `${main}^{tree}`])).toBe(
        sh(origin.bare, ["rev-parse", `${head}^{tree}`]),
      );
      const mr = fake.state().mergeRequests.find((m) => m.iid === 5);
      expect(mr).toMatchObject({ state: "merged", sha: head });
      expect(sh(origin.bare, ["rev-parse", "refs/merge-requests/5/head"])).toBe(head);
    } finally {
      origin.cleanup();
    }
  });

  it("retarget sets the target branch", async () => {
    fake.setState(BASE);
    await client().retarget(5, "feat/x");
    expect(fake.state().mergeRequests.find((m) => m.iid === 5)?.target_branch).toBe("feat/x");
    expect(fake.requests().find((r) => r.method === "PUT")?.body).toEqual({
      target_branch: "feat/x",
    });
  });

  it("markReady puts the current title without GitLab's draft prefix", async () => {
    for (const [title, ready] of [
      ["Draft: chore(docs): wipe", "chore(docs): wipe"],
      ["[Draft] wipe", "wipe"],
      ["(draft) wipe", "wipe"],
      ["Draft - wipe", "wipe"],
      ["Draft emails", "Draft emails"],
    ]) {
      fake.setState({
        ...BASE,
        mergeRequests: [
          {
            iid: 5,
            source_branch: "b5",
            target_branch: "main",
            state: "opened",
            title,
            draft: true,
          },
        ],
      });
      await client().markReady(5);
      const put = fake.requests().find((r) => r.method === "PUT");
      expect(put?.path).toBe("/api/v4/projects/g%2Fr/merge_requests/5");
      expect(put?.body).toEqual({ title: ready });
    }
    expect(fake.state().mergeRequests.find((m) => m.iid === 5)).toMatchObject({
      title: "Draft emails",
      draft: false,
    });
  });

  it("lists an MR's pipelines, newest first as GitLab sends them", async () => {
    const p = (id: number, status: string) => ({
      id,
      sha: `s${id}`,
      status,
      created_at: "2026-11-29T10:00:00Z",
      ref: "x",
    });
    fake.setState({ ...BASE, pipelines: { 5: [p(2, "running"), p(1, "success")] } });
    expect(await client().listMrPipelines(5)).toEqual([
      { id: 2, sha: "s2", status: "running", created_at: "2026-11-29T10:00:00Z" },
      { id: 1, sha: "s1", status: "success", created_at: "2026-11-29T10:00:00Z" },
    ]);
  });

  it("createPipeline posts a branch pipeline for the ref and lists it on its MR", async () => {
    fake.setState(BASE);
    const res = await client().createPipeline("b5");
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ ref: "b5", status: "created" });
    const post = fake.requests().find((r) => r.method === "POST");
    expect(post?.path).toBe("/api/v4/projects/g%2Fr/pipeline");
    expect(post?.query).toEqual({ ref: "b5" });
    const listed = await client().listMrPipelines(5);
    expect(listed[0]).toMatchObject({ id: res.json.id, status: "created" });
  });

  it("a pipeline GitLab will not create comes back as its 400 and message", async () => {
    const message = { base: ["No stages / jobs for this pipeline."] };
    fake.setState({ ...BASE, createPipeline: { status: 400, message } });
    const res = await client().createPipeline("b5");
    expect(res).toEqual({ status: 400, json: { message } });
  });

  it("lists a pipeline's jobs with their status and allow_failure", async () => {
    fake.setState({
      ...BASE,
      jobs: {
        7: [
          { id: 70, name: "test", status: "failed", allow_failure: false, stage: "test" },
          { id: 71, name: "lint", status: "success", allow_failure: true, stage: "test" },
        ],
      },
    });
    expect(await client().getPipelineJobs(7)).toEqual([
      { id: 70, name: "test", status: "failed", allow_failure: false },
      { id: 71, name: "lint", status: "success", allow_failure: true },
    ]);
    expect(fake.requests()[0].path).toBe("/api/v4/projects/g%2Fr/pipelines/7/jobs");
  });

  it("reads a job's log as plain text, even one that parses as JSON", async () => {
    fake.setState({ ...BASE, traces: { 70: "line one\nERROR: Job failed\n", 71: "42" } });
    expect(await client().getJobLog(70)).toBe("line one\nERROR: Job failed\n");
    expect(await client().getJobLog(71)).toBe("42");
    const req = fake.requests()[0];
    expect(req.path).toBe("/api/v4/projects/g%2Fr/jobs/70/trace");
    expect(req.token).toBe(TOKEN);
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
