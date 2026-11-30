// scripts/__tests__/evidence-list.test.ts
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = join(process.cwd(), "templates/scripts/evidence.mjs");
const DIR = mkdtempSync(join(tmpdir(), "evidence-list-"));
let n = 0;

/** A spec whose text after the Goal section is `rest`; `header` goes above the first `## `. */
function spec(rest: string, header = "**Status:** draft"): string {
  n += 1;
  const p = join(DIR, `spec-${n}-design.md`);
  writeFileSync(p, `# T\n\n${header}\n\n## Goal\n\ng\n\n${rest}\n`);
  return p;
}

const list = (...args: string[]) =>
  spawnSync("node", [SCRIPT, "list", ...args], { encoding: "utf8" });

function expectOk(r: SpawnSyncReturns<string>, stdout: string) {
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  expect(r.stdout).toBe(stdout);
}

function expectRefused(r: SpawnSyncReturns<string>, ...lines: unknown[]) {
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr.trimEnd().split("\n")).toEqual(lines);
}

const NONE = "## Proof obligations\n\nNone beyond the tests. Nothing here is checked by hand.";

describe("evidence list — the section", () => {
  it("prints none for the none form, reason on the same line or the next", () => {
    expectOk(list(spec(NONE)), "none\n");
    expectOk(
      list(
        spec(
          "## Proof obligations\n\nNone beyond the tests.\nOnly a script changes.\n\n## Later\n\nx",
        ),
      ),
      "none\n",
    );
  });

  it("refuses a spec with no section, whatever its Reviewed line says", () => {
    const p = spec("## Design\n\nd", "**Reviewed:** round 1 (2026-01-01) · round 2 (2026-01-02).");
    expectRefused(
      list(p),
      `evidence: ${p}: no '## Proof obligations' section — add the heading and 'None beyond the tests.' with one sentence saying why`,
    );
  });

  it("refuses an empty section and one that is neither form", () => {
    for (const body of [
      "## Proof obligations\n\n## Later\n\nx",
      "## Proof obligations\n\nTo be decided.",
    ]) {
      const p = spec(body);
      expectRefused(
        list(p),
        `evidence: ${p}: '## Proof obligations' holds no obligation — list them or write 'None beyond the tests.' with one sentence saying why`,
      );
    }
  });

  it("refuses the none form without a reason, and 'None beyond the tests' without its period", () => {
    const a = spec("## Proof obligations\n\nNone beyond the tests.");
    expectRefused(
      list(a),
      `evidence: ${a}: 'None beyond the tests.' needs one sentence saying why`,
    );
    const b = spec("## Proof obligations\n\nNone beyond the tests");
    expectRefused(list(b), expect.stringContaining("holds no obligation"));
  });

  it("refuses two sections in one spec", () => {
    const p = spec(`${NONE}\n\n${NONE}`);
    expectRefused(list(p), `evidence: ${p}: more than one '## Proof obligations' section`);
  });

  it("a quoted heading is not the section", () => {
    const fenced = spec("## Design\n\n```\n## Proof obligations\n\nNone beyond the tests. x\n```");
    expectRefused(list(fenced), expect.stringContaining("no '## Proof obligations' section"));
    expectOk(
      list(
        spec(
          `## Design\n\n~~~md\n## Proof obligations\n~~~\n\n${NONE}`,
          "**Status:** has a `## Proof obligations` section",
        ),
      ),
      "none\n",
    );
  });

  it("reads CRLF like LF", () => {
    const p = spec(NONE);
    writeFileSync(p, readFileSync(p, "utf8").replace(/\n/g, "\r\n"));
    expectOk(list(p), "none\n");
  });

  it("is a usage error without a spec, for an unknown subcommand or option", () => {
    const usage =
      "evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...";
    expectRefused(list(), usage);
    expectRefused(list("--bogus", "x", spec(NONE)), usage);
    expectRefused(
      spawnSync("node", [SCRIPT, "nope"], { encoding: "utf8" }),
      "evidence: unknown subcommand 'nope' — the subcommands are listed at the top of evidence.mjs",
    );
  });

  it("names a missing file and still reports the other specs' reasons", () => {
    const p = spec("## Design\n\nd");
    expectRefused(
      list("/nope/a-design.md", p),
      "evidence: /nope/a-design.md: no such file",
      expect.stringContaining(`${p}: no '## Proof obligations' section`),
    );
  });
});
