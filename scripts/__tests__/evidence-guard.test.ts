// scripts/__tests__/evidence-guard.test.ts
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "templates/scripts/evidence.mjs");
const FOLDER = "docs/superpowers/evidence/settings/slice-3";
const ROOTF = "docs/superpowers/evidence";

const git = (dir: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
const write = (dir: string, files: Record<string, string | null>) => {
  for (const [path, text] of Object.entries(files)) {
    const full = join(dir, path);
    if (text === null) rmSync(full, { force: true });
    else {
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
  }
};
/** Writes the files (null deletes one), stages everything, commits, returns the full id. */
const commit = (dir: string, files: Record<string, string | null>, subject = "c") => {
  write(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--allow-empty", "-m", subject);
  return git(dir, "rev-parse", "HEAD");
};
const repo = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "ev-guard-"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "t");
  git(dir, "config", "user.email", "t@example.test");
  git(dir, "config", "commit.gpgsign", "false");
  commit(dir, files);
  return dir;
};
const guard = (dir: string, ...args: string[]) =>
  spawnSync("node", [SCRIPT, "guard", ...args], { cwd: dir, encoding: "utf8" });

const OB =
  "### O1 — T\n\n- **Claim:** c\n- **Reference:** r\n- **Method:** m\n- **Pass rule:** exact\n- **Artefact:** a";
const SPEC = (section: string, tail = "x") =>
  `# S\n\n## Proof obligations\n\n${section}\n\n## Non-goals\n\n${tail}\n`;
const PLAN = (proves: string | null, body = "b") =>
  `# P\n\n**Owns:** x.\n${proves === null ? "" : `**Proves:** ${proves}\n`}\n## Task 1\n\n${body}\n`;
const KINDS = (rule: string, tail = "x") =>
  `# A\n\n## Evidence kinds\n\n### k\n\n- **Method:** m\n- **Pass rule:** ${rule}\n- **Artefact:** a\n\n## Other\n\n${tail}\n`;
const START: Record<string, string> = {
  "s.md": SPEC(OB),
  "p1.md": PLAN("O1"),
  "p2.md": PLAN("none"),
  "AGENTS.md": KINDS("exact"),
  "src/a.txt": "a\n",
};
const objective = (dir: string, base: string, ...more: string[]) =>
  guard(
    dir,
    "objective",
    "--base",
    base,
    "--head",
    "HEAD",
    "--specs",
    "s.md",
    "--plans",
    "p1.md",
    "p2.md",
    "--kinds-file",
    "AGENTS.md",
    ...more,
  );
const QUOTED = "```\n## Proof obligations\n\n**Proves:** none\n```";

describe("guard objective", () => {
  it("accepts code, a plan's tasks, prose outside the sections and text quoted in a fence", () => {
    const dir = repo(START),
      base = git(dir, "rev-parse", "HEAD");
    commit(dir, {
      "src/a.txt": "b\n",
      "s.md": SPEC(OB, QUOTED),
      "p1.md": PLAN("O1", `other\n\n**Proves:** none\n\n${QUOTED}`),
      "AGENTS.md": KINDS("exact", "y"),
    });
    const r = objective(dir, base);
    expect([r.status, r.stdout, r.stderr]).toEqual([0, "", ""]);
  });

  it.each([
    [
      "a loosened pass rule in the spec",
      { "s.md": SPEC(OB.replace("exact", "close enough")) },
      "evidence: s.md: the '## Proof obligations' section differs between the two commits",
    ],
    [
      "a section replaced by the none form",
      { "s.md": SPEC("None beyond the tests. x") },
      "evidence: s.md: the '## Proof obligations' section differs between the two commits",
    ],
    [
      "a deleted spec",
      { "s.md": null },
      "evidence: s.md: the '## Proof obligations' section differs between the two commits",
    ],
    [
      "a loosened kind",
      { "AGENTS.md": KINDS("within 4px") },
      "evidence: AGENTS.md: the '## Evidence kinds' section differs between the two commits",
    ],
    [
      "a later slice's plan taking the obligation",
      { "p2.md": PLAN("O1") },
      "evidence: p2.md: the '**Proves:**' line differs between the two commits",
    ],
    [
      "a plan that lost its line",
      { "p1.md": PLAN(null) },
      "evidence: p1.md: the '**Proves:**' line differs between the two commits",
    ],
  ])("refuses %s", (_name, files, line) => {
    const dir = repo(START),
      base = git(dir, "rev-parse", "HEAD");
    commit(dir, files);
    const r = objective(dir, base);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr.trim()).toBe(line);
  });

  it("reports every violation, and a change made and committed back is none", () => {
    const dir = repo(START),
      base = git(dir, "rev-parse", "HEAD");
    commit(dir, { "s.md": SPEC("None beyond the tests. x"), "p1.md": PLAN("none") });
    expect(objective(dir, base).stderr.trim().split("\n")).toHaveLength(2);
    commit(dir, { "s.md": START["s.md"], "p1.md": START["p1.md"] });
    expect(objective(dir, base).status).toBe(0);
  });

  it("compares no kinds without --kinds-file, and refuses a path at neither commit and a ref that is no commit", () => {
    const dir = repo(START),
      base = git(dir, "rev-parse", "HEAD");
    commit(dir, { "AGENTS.md": KINDS("within 4px") });
    expect(
      guard(
        dir,
        "objective",
        "--base",
        base,
        "--head",
        "HEAD",
        "--specs",
        "s.md",
        "--plans",
        "p1.md",
      ).status,
    ).toBe(0);
    expect(
      guard(
        dir,
        "objective",
        "--base",
        base,
        "--head",
        "HEAD",
        "--specs",
        "nope.md",
        "--plans",
        "p1.md",
      ).stderr.trim(),
    ).toBe("evidence: nope.md: no such file at either commit");
    expect(
      guard(
        dir,
        "objective",
        "--base",
        "nope",
        "--head",
        "HEAD",
        "--specs",
        "s.md",
        "--plans",
        "p1.md",
      ).stderr.trim(),
    ).toBe("evidence: nope: not a commit");
    expect(
      guard(dir, "objective", "--head", "HEAD", "--specs", "s.md", "--plans", "p1.md").stderr,
    ).toContain("evidence: usage: evidence.mjs guard objective");
    expect(guard(dir, "nope").stderr.trim()).toBe(
      "evidence: usage: evidence.mjs guard objective|commits|snapshot|verify ...",
    );
  });
});

describe("guard commits", () => {
  const commits = (dir: string, base: string, ...recorded: string[]) =>
    guard(
      dir,
      "commits",
      "--base",
      base,
      "--head",
      "HEAD",
      "--folder",
      ROOTF,
      ...recorded.flatMap((c) => ["--recorded", c]),
    );

  it("accepts recorded evidence commits and commits that leave the folder alone", () => {
    const dir = repo(START),
      base = git(dir, "rev-parse", "HEAD");
    commit(dir, { "src/a.txt": "b\n" });
    const e = commit(dir, { [`${FOLDER}/results.json`]: "{}" }, "docs(evidence): slice 3");
    const r = commits(dir, base, e);
    expect([r.status, r.stdout, r.stderr]).toEqual([0, "", ""]);
    expect(commits(dir, e).status).toBe(0); // nothing in the range, nothing recorded
  });

  it("refuses every other commit that touches the folder, whatever its subject", () => {
    const dir = repo(START),
      base = git(dir, "rev-parse", "HEAD");
    const e = commit(dir, { [`${FOLDER}/results.json`]: "{}" }, "docs(evidence): slice 3");
    const edit = commit(
      dir,
      { [`${FOLDER}/results.json`]: "{ }", "src/a.txt": "b\n" },
      "fix: tidy",
    );
    const imitation = commit(dir, { [`${FOLDER}/o1.txt`]: "x" }, "docs(evidence): slice 3");
    const removal = commit(
      dir,
      { [`${FOLDER}/results.json`]: null, [`${FOLDER}/o1.txt`]: null },
      "chore: clean up",
    );
    const r = commits(dir, base, e);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr.trim().split("\n").sort()).toEqual(
      [edit, imitation, removal]
        .map((c) => `evidence: ${c}: touches ${ROOTF} and is not a recorded evidence commit`)
        .sort(),
    );
  });
});

/** START plus an ignore list and a generated file, with old.txt left untracked. */
const tree = () => {
  const dir = repo({
    ...START,
    ".gitignore": "dist/\n.claude/settings.local.json\n",
    "next-env.d.ts": "v1\n",
  });
  writeFileSync(join(dir, "old.txt"), "untracked before\n");
  return dir;
};
const snapshot = (dir: string, ...touches: string[]) => {
  const out = join(mkdtempSync(join(tmpdir(), "ev-snap-")), "snapshot.json");
  return {
    out,
    r: guard(
      dir,
      "snapshot",
      "--out",
      out,
      "--folder",
      FOLDER,
      ...touches.flatMap((t) => ["--touches", t]),
    ),
  };
};
/** The snapshot's git blob id, which the orchestrator records when ev3 writes it. */
const idOf = (out: string) =>
  execFileSync("git", ["hash-object", out], { encoding: "utf8" }).trim();
const verify = (dir: string, out: string, ...touches: string[]) =>
  guard(
    dir,
    "verify",
    "--snapshot",
    out,
    "--hash",
    idOf(out),
    "--folder",
    FOLDER,
    ...touches.flatMap((t) => ["--touches", t]),
  );
const put = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

describe("guard snapshot and verify", () => {
  it("accept a run that wrote into the folder, an ignored file and a path the kind declares", () => {
    const dir = tree(),
      { out, r } = snapshot(dir, "next-env.d.ts");
    expect([r.status, r.stdout, r.stderr]).toEqual([0, "", ""]);
    expect(Object.keys(JSON.parse(readFileSync(out, "utf8"))).sort()).toEqual([
      "branch",
      "config",
      "head",
      "hooks",
      "settings",
      "untracked",
    ]);
    put(dir, `${FOLDER}/results.json`, "{}");
    put(dir, "dist/out.js", "x");
    put(dir, "next-env.d.ts", "v2\n");
    const v = verify(dir, out, "next-env.d.ts");
    expect([v.status, v.stdout, v.stderr]).toEqual([0, "", ""]);
    expect(readFileSync(join(dir, "next-env.d.ts"), "utf8")).toBe("v1\n"); // restored by the script, not by the agent
  });

  it("a committed folder moved out of the tree, uncommitted, is not a change", () => {
    const dir = tree();
    commit(dir, { [`${FOLDER}/results.json`]: "{}" }, "docs(evidence): slice 3");
    rmSync(join(dir, FOLDER), { recursive: true });
    const { out, r } = snapshot(dir);
    expect(r.status).toBe(0);
    put(dir, `${FOLDER}/results.json`, "{ }");
    expect(verify(dir, out).status).toBe(0);
  });

  it.each([
    [
      "an edited tracked file",
      (dir: string) => put(dir, "src/a.txt", "edited\n"),
      "evidence: src/a.txt: tracked file changed outside the evidence folder",
    ],
    [
      "a deleted tracked file",
      (dir: string) => rmSync(join(dir, "src/a.txt")),
      "evidence: src/a.txt: tracked file changed outside the evidence folder",
    ],
    [
      "a declared path left changed and not passed",
      (dir: string) => put(dir, "next-env.d.ts", "v2\n"),
      "evidence: next-env.d.ts: tracked file changed outside the evidence folder",
    ],
    [
      "a new untracked file",
      (dir: string) => put(dir, "notes/run.md", "x"),
      "evidence: notes/run.md: new untracked file outside the evidence folder",
    ],
    [
      "a commit",
      (dir: string) => git(dir, "commit", "-q", "--allow-empty", "-m", "x"),
      "evidence: HEAD: moved from ",
    ],
    [
      "another branch",
      (dir: string) => git(dir, "checkout", "-q", "-b", "other"),
      "evidence: branch: changed from 'main' to 'other'",
    ],
    [
      "a settings file",
      (dir: string) => put(dir, ".claude/settings.local.json", "{}"),
      "evidence: .claude/settings.local.json: changed",
    ],
    [
      "a git hook",
      (dir: string) => put(dir, ".git/hooks/pre-commit", "#!/bin/sh\n"),
      "pre-commit: git hook changed",
    ],
    [
      "a change to the repository's git config",
      (dir: string) => git(dir, "config", "core.sshCommand", "/tmp/evil"),
      "evidence: git config: changed",
    ],
  ])("verify refuses %s", (_name, act, line) => {
    const dir = tree(),
      { out } = snapshot(dir);
    act(dir);
    const v = verify(dir, out);
    expect(v.status).toBe(2);
    expect(v.stdout).toBe("");
    expect(v.stderr.trim().split("\n")).toHaveLength(1);
    expect(v.stderr).toContain(line);
  });

  it("verify names the likely cause of a changed settings file", () => {
    const dir = tree(),
      { out } = snapshot(dir);
    put(dir, ".claude/settings.local.json", "{}");
    expect(verify(dir, out).stderr).toContain("don't ask again");
  });

  it("verify refuses a snapshot rewritten after it was recorded", () => {
    const dir = tree(),
      { out } = snapshot(dir);
    const id = idOf(out);
    const head = commit(dir, { "src/a.txt": "unreviewed\n" }, "feat: planted");
    const snap = JSON.parse(readFileSync(out, "utf8"));
    writeFileSync(out, `${JSON.stringify({ ...snap, head })}\n`);
    const v = guard(dir, "verify", "--snapshot", out, "--hash", id, "--folder", FOLDER);
    expect(v.status).toBe(2);
    expect(v.stdout).toBe("");
    expect(v.stderr.trim()).toBe(
      `evidence: ${out}: changed since it was recorded — the comparison cannot be trusted`,
    );
    expect(guard(dir, "verify", "--snapshot", out, "--folder", FOLDER).stderr).toContain(
      "evidence: usage: evidence.mjs guard verify",
    );
  });

  it("verify notices a settings link that points nowhere", () => {
    const dir = tree(),
      { out } = snapshot(dir);
    mkdirSync(join(dir, ".claude"), { recursive: true });
    symlinkSync("/nowhere/settings.json", join(dir, ".claude/settings.local.json"));
    const v = verify(dir, out);
    expect(v.status).toBe(2);
    expect(v.stderr).toContain("evidence: .claude/settings.local.json: changed");
  });

  it("reports every violation of one run", () => {
    const dir = tree(),
      { out } = snapshot(dir);
    put(dir, "src/a.txt", "edited\n");
    put(dir, "notes.md", "x");
    put(dir, ".git/hooks/pre-push", "x");
    expect(verify(dir, out).stderr.trim().split("\n")).toHaveLength(3);
  });

  it("snapshot refuses a tree that is not committed code, and writes nothing", () => {
    const dir = tree();
    put(dir, "src/a.txt", "edited\n");
    const { out, r } = snapshot(dir);
    expect(r.status).toBe(2);
    expect(r.stderr.trim()).toBe("evidence: src/a.txt: uncommitted change before the evidence run");
    expect(existsSync(out)).toBe(false);
  });

  it.each([
    ".",
    "src",
    "/etc/passwd",
    "../x",
    "src/../src/a.txt",
    "",
    FOLDER,
    `${FOLDER}/results.json`,
  ])("refuses the Touches path '%s' and restores nothing", (path) => {
    const dir = tree(),
      { out } = snapshot(dir);
    put(dir, "src/a.txt", "edited\n");
    put(dir, "next-env.d.ts", "v2\n");
    const v = verify(dir, out, "next-env.d.ts", path);
    expect(v.status).toBe(2);
    expect(v.stderr.trim()).toBe(
      `evidence: --touches ${path}: must be a repository-relative file outside the evidence folder`,
    );
    expect(readFileSync(join(dir, "src/a.txt"), "utf8")).toBe("edited\n");
    expect(readFileSync(join(dir, "next-env.d.ts"), "utf8")).toBe("v2\n");
    expect(snapshot(dir, path).r.stderr).toContain(
      `evidence: --touches ${path}: must be a repository-relative file outside the evidence folder`,
    );
  });

  it("skips a Touches path HEAD does not track", () => {
    const dir = tree(),
      { out } = snapshot(dir, "generated.d.ts");
    expect(verify(dir, out, "generated.d.ts").status).toBe(0);
    put(dir, "generated.d.ts", "x");
    expect(verify(dir, out, "generated.d.ts").stderr.trim()).toBe(
      "evidence: generated.d.ts: new untracked file outside the evidence folder",
    );
  });
});
