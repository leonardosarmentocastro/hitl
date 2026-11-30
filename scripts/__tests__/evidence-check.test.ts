// scripts/__tests__/evidence-check.test.ts
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "templates/scripts/evidence.mjs");
const DIR = mkdtempSync(join(tmpdir(), "evidence-check-"));
let n = 0;

const NONE = "None beyond the tests. Nothing to show.";
const ob = (k: number) =>
  `### O${k} — Claim ${k}\n\n- **Claim:** c.\n- **Reference:** r.\n- **Method:** m.\n- **Pass rule:** p.\n- **Artefact:** a.\n`;

/** A spec whose `## Proof obligations` body is `section`; `null` writes no section. */
function spec(section: string | null): string {
  n += 1;
  const p = join(DIR, `spec-${n}-design.md`);
  const po = section === null ? "" : `\n## Proof obligations\n\n${section}\n`;
  writeFileSync(p, `# S\n\n## Goal\n\ng\n${po}\n## Non-goals\n\nx\n`);
  return p;
}

/** A plan whose header block ends with `header` (`""` writes no Proves line). */
function plan(header: string, body = "body", eol = "\n"): string {
  n += 1;
  const p = join(DIR, `plan-${n}.md`);
  const text = `# P\n\n**Owns:** x.\n${header}\n\n## Task 1\n\n${body}\n`;
  writeFileSync(p, text.replace(/\n/g, eol));
  return p;
}

const run = (specs: string[], plans: string[]) =>
  spawnSync("node", [SCRIPT, "check", "--specs", ...specs, "--plans", ...plans], {
    encoding: "utf8",
  });

function expectOk(r: SpawnSyncReturns<string>, lines: string[]) {
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  expect(r.stdout.trim().split("\n")).toEqual(lines);
}

function expectRefused(r: SpawnSyncReturns<string>, messages: string[]) {
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr.trim().split("\n")).toHaveLength(messages.length);
  for (const m of messages) expect(r.stderr).toContain(m);
}

describe("evidence check", () => {
  it("prints each plan's ids when every obligation is proved once", () => {
    const s = spec(ob(1) + ob(2) + ob(3));
    const a = plan("**Proves:** O1, O3"),
      b = plan("**Proves:** O2"),
      c = plan("**Proves:** none");
    expectOk(run([s], [a, b, c]), [`${a}\tO1,O3`, `${b}\tO2`, `${c}\tnone`]);
  });

  it("reads ids spread over two specs", () => {
    const a = plan("**Proves:** O1"),
      b = plan("**Proves:** O2");
    expectOk(run([spec(ob(1)), spec(ob(2))], [a, b]), [`${a}\tO1`, `${b}\tO2`]);
  });

  it("refuses an obligation no plan proves", () => {
    expectRefused(run([spec(ob(1) + ob(2))], [plan("**Proves:** O1")]), [
      "evidence: O2: no plan proves it",
    ]);
  });

  it("refuses an obligation two plans prove", () => {
    const a = plan("**Proves:** O1"),
      b = plan("**Proves:** O1");
    expectRefused(run([spec(ob(1))], [a, b]), [
      `evidence: O1: proved by more than one plan — ${a}, ${b}`,
    ]);
  });

  it("refuses an id no spec has", () => {
    const a = plan("**Proves:** O1, O9");
    expectRefused(run([spec(ob(1))], [a]), [`evidence: ${a}: proves O9, which no spec declares`]);
  });

  it("refuses an id when every spec says none", () => {
    const a = plan("**Proves:** O1");
    expectRefused(run([spec(NONE)], [a]), [`evidence: ${a}: proves O1, which no spec declares`]);
  });

  it("reports every reason, one line each", () => {
    const a = plan("**Proves:** O9");
    expectRefused(run([spec(ob(1))], [a]), [
      `evidence: ${a}: proves O9, which no spec declares`,
      "evidence: O1: no plan proves it",
    ]);
  });

  it("passes a spec refusal through and judges no assignment", () => {
    const s = spec(null);
    expectRefused(run([s], [plan("**Proves:** O1")]), [
      `evidence: ${s}: no '## Proof obligations' section`,
    ]);
  });

  it("refuses a missing plan file", () => {
    expectRefused(run([spec(NONE)], [join(DIR, "absent.md")]), [
      `evidence: ${join(DIR, "absent.md")}: no such file`,
    ]);
  });

  it("refuses a call without --plans or without --specs", () => {
    const usage = "evidence: usage: evidence.mjs check --specs <spec>... --plans <plan>...";
    expectRefused(
      spawnSync("node", [SCRIPT, "check", "--specs", spec(NONE)], { encoding: "utf8" }),
      [usage],
    );
    expectRefused(
      spawnSync("node", [SCRIPT, "check", "--plans", plan("**Proves:** none")], {
        encoding: "utf8",
      }),
      [usage],
    );
  });
});
