// scripts/__tests__/pr-shim.test.ts
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const FAKE_GH_DIR = join(ROOT, "scripts/__fixtures__/fake-gh");

/**
 * Run one checked-in shim in place, from a working directory that is not the plugin root: by
 * default a git repository whose origin is on GitHub, or (repo false) not a repository at all.
 */
function runShim(
  shimPath: string,
  args: string[],
  mode = "ok",
  extraEnv: Record<string, string> = {},
  repo = true,
) {
  const dir = mkdtempSync(join(tmpdir(), "hitl-shim-"));
  if (repo) {
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
    execFileSync("git", ["remote", "add", "origin", "git@github.com:o/r.git"], { cwd: dir });
  }
  const log = join(dir, "gh.log");
  writeFileSync(log, "");
  const r = spawnSync(join(ROOT, shimPath), args, {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${FAKE_GH_DIR}:${process.env.PATH}`,
      FAKE_GH_LOG: log,
      FAKE_GH_MODE: mode,
      ...extraEnv,
    },
  });
  const calls = readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
  let json: unknown = null;
  try {
    json = r.stdout.trim() === "" ? null : JSON.parse(r.stdout);
  } catch {
    json = { unparsable: r.stdout };
  }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json, calls };
}

const RECORD = {
  number: 12,
  ref: "#12",
  url: "https://github.com/o/r/pull/12",
  head: "feat/x-slice-1-api",
  base: "feat/x",
  state: "open",
  draft: true,
  title: "Slice 1: api",
  body: "Plan: docs/superpowers/plans/p.md",
  head_sha: "abc1234",
};

describe.each([
  ["installed", "scripts/hitl/pr.sh"],
  ["plugin", "runtime/pr/pr.sh"],
])("the %s shim (%s)", (_where, shimPath) => {
  const shim = (args: string[], mode = "ok", extraEnv: Record<string, string> = {}) =>
    runShim(shimPath, args, mode, extraEnv);

  describe("pr.sh view", () => {
    it("returns the record with reviews and comments and exit 0", () => {
      const r = shim(["view", "12"]);
      expect(r.status).toBe(0);
      expect(r.json).toEqual({
        ...RECORD,
        reviews: [{ author: "ana", state: "changes_requested", body: "rename it" }],
        comments: [{ author: "bo", body: "+1", created_at: "2026-09-16T10:00:00Z" }],
      });
      expect(r.calls).toHaveLength(1);
      expect(r.calls[0]).toMatch(/^pr view 12 --json .*reviews.*comments.* --jq /);
    });
  });

  describe("pr.sh list", () => {
    it("returns an array of records for the head prefix, state all by default", () => {
      const r = shim(["list", "--head-prefix", "feat/x-slice-"]);
      expect(r.status).toBe(0);
      expect(Array.isArray(r.json)).toBe(true);
      expect((r.json as unknown[]).length).toBe(2);
      expect((r.json as { state: string }[])[1].state).toBe("merged");
      expect(r.calls[0]).toMatch(/^pr list --state all --limit \d+ --json .* --jq /);
      expect(r.calls[0]).toContain("feat/x-slice-");
    });

    it("narrows on the server by head and keeps only exact prefix matches", () => {
      const r = shim(["list", "--head-prefix", "feat/x-slice-"], "raw");
      expect(r.status).toBe(0);
      expect(r.calls[0]).toContain("--search head:feat/x-slice- ");
      expect(r.json).toEqual([
        {
          number: 12,
          ref: "#12",
          url: "https://github.com/o/r/pull/12",
          head: "feat/x-slice-1-api",
          base: "feat/x",
          state: "open",
          draft: false,
          title: "t",
          body: "",
          head_sha: "sha12",
        },
      ]);
    });

    it("fails loudly instead of returning a list cut off at the limit", () => {
      const r = shim(["list", "--head-prefix", "feat/x-slice-"], "raw", {
        FAKE_GH_LIST_TOTAL: "500",
      });
      expect(r.status).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toMatch(/more than \d+ PRs/);
    });

    it("matches a prefix containing a quote or backslash literally", () => {
      const r = shim(["list", "--head-prefix", 'feat/x"q'], "raw");
      expect(r.status).toBe(0);
      expect(r.calls[0]).toContain('startswith("feat/x\\"q")');
      expect((r.json as { number: number }[]).map((p) => p.number)).toEqual([14]);

      const b = shim(["list", "--head-prefix", "feat\\"], "raw");
      expect(b.status).toBe(0);
      expect(b.calls[0]).toContain('startswith("feat\\\\")');
      expect(b.json).toEqual([]);
    });

    it("passes --state through", () => {
      const r = shim(["list", "--head-prefix", "feat/x", "--state", "open"]);
      expect(r.status).toBe(0);
      expect(r.calls[0]).toContain("--state open");
    });
  });

  describe("pr.sh exit contract", () => {
    it("exits 2 and passes gh's stderr through on a backend failure", () => {
      const r = shim(["view", "12"], "fail");
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("fake failure");
      expect(r.stdout).toBe("");
    });

    it("exits 1 on a usage error without calling gh", () => {
      for (const args of [
        [],
        ["view"],
        ["view", "abc"],
        ["list"],
        ["edit", "12"],
        ["create", "--base", "x"],
        ["nope"],
      ]) {
        const r = shim(args);
        expect(r.status, args.join(" ")).toBe(1);
        expect(r.stdout, args.join(" ")).toBe("");
        expect(r.calls, args.join(" ")).toHaveLength(0);
      }
    });

    it("exits 1 with the usage message when a flag is missing its value", () => {
      for (const args of [
        ["create", "--base"],
        ["list", "--head-prefix"],
        ["list", "--head-prefix", "feat/x", "--state"],
        ["edit", "12", "--body-file"],
      ]) {
        const r = shim(args);
        expect(r.status, args.join(" ")).toBe(1);
        expect(r.stderr, args.join(" ")).toMatch(/^pr\.sh: .*needs a value/);
        expect(r.stderr, args.join(" ")).toContain("usage: pr.sh");
        expect(r.calls, args.join(" ")).toHaveLength(0);
      }
    });
  });

  function bodyFile(text = "What — x\n") {
    const p = join(mkdtempSync(join(tmpdir(), "hitl-body-")), "body.md");
    writeFileSync(p, text);
    return p;
  }

  describe("pr.sh create", () => {
    it("creates and returns the record", () => {
      const body = bodyFile();
      const r = shim([
        "create",
        "--base",
        "feat/x",
        "--head",
        "feat/x-slice-1-api",
        "--title",
        "Slice 1: api",
        "--body-file",
        body,
        "--draft",
      ]);
      expect(r.status).toBe(0);
      expect(r.json).toEqual(RECORD);
      expect(r.calls[0]).toBe(
        `pr create --base feat/x --head feat/x-slice-1-api --title Slice 1: api --body-file ${body} --draft`,
      );
      expect(r.calls[1]).toMatch(/^pr view feat\/x-slice-1-api --json /);
    });

    it("omits --draft unless asked", () => {
      const r = shim([
        "create",
        "--base",
        "feat/x",
        "--head",
        "feat/x-slice-1-api",
        "--title",
        "t",
        "--body-file",
        bodyFile(),
      ]);
      expect(r.status).toBe(0);
      expect(r.calls[0]).not.toContain("--draft");
    });

    it("exits 3 with the existing record when the head already has a PR", () => {
      const r = shim(
        [
          "create",
          "--base",
          "feat/x",
          "--head",
          "feat/x-slice-1-api",
          "--title",
          "t",
          "--body-file",
          bodyFile(),
        ],
        "exists",
      );
      expect(r.status).toBe(3);
      expect(r.json).toEqual(RECORD);
      expect(r.stdout.trim().split("\n")).toHaveLength(1);
      expect(r.calls).toHaveLength(2);
      expect(r.calls[1]).toMatch(/^pr view feat\/x-slice-1-api --json /);
    });
  });

  describe("pr.sh retarget", () => {
    it("changes the PR's base and returns the record", () => {
      const r = shim(["retarget", "7", "--base", "feat/x"]);
      expect(r.status).toBe(0);
      expect((r.json as { base: string }).base).toBe("feat/x");
      expect(r.calls[0]).toBe("pr edit 7 --base feat/x");
      expect(r.calls[1]).toMatch(/^pr view 7 --json /);
    });

    it("prints the record with the new base", () => {
      const r = shim(["retarget", "7", "--base", "feat/x-slice-2-web"]);
      expect(r.status).toBe(0);
      expect((r.json as { base: string }).base).toBe("feat/x-slice-2-web");
    });

    it("exits 1 without --base or with a non-numeric number, without calling gh", () => {
      for (const args of [["retarget", "7"], ["retarget", "x", "--base", "b"], ["retarget"]]) {
        const r = shim(args);
        expect(r.status, args.join(" ")).toBe(1);
        expect(r.stdout, args.join(" ")).toBe("");
        expect(r.calls, args.join(" ")).toHaveLength(0);
      }
    });

    it("exits 2 when gh fails", () => {
      const r = shim(["retarget", "7", "--base", "feat/x"], "fail");
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("fake failure");
    });

    it("is listed in the usage message", () => {
      expect(shim(["nope"]).stderr).toContain("retarget <number> --base <b>");
    });
  });

  describe("pr.sh edit and comment", () => {
    it("edit replaces the body and returns the record", () => {
      const body = bodyFile();
      const r = shim(["edit", "12", "--body-file", body]);
      expect(r.status).toBe(0);
      expect(r.json).toEqual(RECORD);
      expect(r.calls[0]).toBe(`pr edit 12 --body-file ${body}`);
    });

    it("comment appends and returns the record", () => {
      const body = bodyFile("## Review decisions\n");
      const r = shim(["comment", "12", "--body-file", body]);
      expect(r.status).toBe(0);
      expect(r.json).toEqual(RECORD);
      expect(r.calls[0]).toBe(`pr comment 12 --body-file ${body}`);
    });
  });

  describe("pr.sh blob-url", () => {
    const SHA = "0123456789abcdef0123456789abcdef01234567";
    it("blob-url prints the raw link prefix at the commit", () => {
      const r = shim(["blob-url", SHA]);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe(`https://github.com/o/r/raw/${SHA}/\n`);
      // the repository of the push remote, never gh's default one (a fork's upstream)
      expect(r.calls).toEqual(["repo view git@github.com:o/r.git --json url --jq .url"]);
    });
    it("blob-url exits 1 without a full sha, calling nothing, and 2 when gh fails", () => {
      for (const args of [
        ["blob-url"],
        ["blob-url", "abc1234"],
        ["blob-url", SHA.toUpperCase()],
        ["blob-url", SHA, "x"],
      ]) {
        const r = shim(args);
        expect(r.status, args.join(" ")).toBe(1);
        expect(r.calls).toHaveLength(0);
      }
      expect(shim(["blob-url", SHA], "fail").status).toBe(2);
      expect(shim(["nope"]).stderr).toContain("pr.sh blob-url <sha>");
    });
  });
});

describe("the plugin shim outside a repository", () => {
  it("still exits 1 on a usage error, calling nothing", () => {
    for (const args of [[], ["view"], ["list"], ["nope"]]) {
      const r = runShim("runtime/pr/pr.sh", args, "ok", {}, false);
      expect(r.status, args.join(" ")).toBe(1);
      expect(r.stdout, args.join(" ")).toBe("");
      expect(r.stderr, args.join(" ")).toContain("usage: pr.sh");
      expect(r.calls, args.join(" ")).toHaveLength(0);
    }
  });
});

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((p) => join(dir, p))
    .filter((p) => statSync(p).isFile());
}

describe("no template calls gh directly", () => {
  it("mentions `gh pr` only in the GitHub backend", () => {
    const offenders = filesUnder(join(ROOT, "templates"))
      .filter((p) => !p.endsWith("templates/scripts/backends/github.sh"))
      .filter((p) => readFileSync(p, "utf8").includes("gh pr"));
    expect(offenders).toEqual([]);
  });
});
