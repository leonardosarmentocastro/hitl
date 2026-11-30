// scripts/__tests__/evidence-guard.test.ts
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
