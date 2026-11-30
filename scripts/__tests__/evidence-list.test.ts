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

const ob = (id: string, title: string, parts: Record<string, string>) =>
  `### ${id} — ${title}\n\n${Object.entries(parts)
    .map(([k, v]) => `- **${k}:** ${v}`)
    .join("\n")}\n`;
const FULL = { Claim: "c", Reference: "r", Method: "m", "Pass rule": "p", Artefact: "a" };
const section = (...obs: string[]) => `## Proof obligations\n\n${obs.join("\n")}`;

describe("evidence list — obligations", () => {
  it("prints one line per obligation, a dash for no kind", () => {
    const p = spec(
      section(
        ob("O1", "The list filters by tag", FULL),
        ob("O2", "Export runs — end to end", { ...FULL, Tools: "command: node" }),
      ) + "\n## Later\n\nx",
    );
    expectOk(list(p), "O1\t-\tThe list filters by tag\nO2\t-\tExport runs — end to end\n");
  });

  it("joins continuation lines and ignores prose between bullets", () => {
    const p = spec(
      "## Proof obligations\n\n### O1 — T\n\nA note.\n\n- **Claim:** first\n  second\n- **Reference:** r\n- **Method:** m\n- **Pass rule:** p\n- **Artefact:** a\n\n#### Detail\n",
    );
    expectOk(list(p), "O1\t-\tT\n");
  });

  it("refuses each missing part by name, in order", () => {
    const p = spec(section(ob("O3", "T", { Claim: "c", Method: "m", Artefact: " " })));
    expectRefused(
      list(p),
      "evidence: O3: missing part 'Reference'",
      "evidence: O3: missing part 'Pass rule'",
      "evidence: O3: missing part 'Artefact'",
    );
  });

  it("refuses an unknown part and a part written twice", () => {
    const p = spec(section(ob("O1", "T", { ...FULL, Passrule: "x" }) + "- **Claim:** again\n"));
    expectRefused(
      list(p),
      "evidence: O1: unknown part 'Passrule'",
      "evidence: O1: part 'Claim' written twice",
    );
  });

  it("refuses a heading out of form", () => {
    for (const h of ["### O01 — T", "### O0 — T", "### O1 - T", "### O1 —", "### Notes"]) {
      const p = spec(`## Proof obligations\n\n${h}\n\n- **Claim:** c`);
      expectRefused(
        list(p),
        `evidence: ${p}: heading '${h}' is out of form — use '### O<N> — <claim>', <N> a positive integer without leading zeros`,
      );
    }
  });

  it("refuses an id declared in two specs", () => {
    const a = spec(section(ob("O1", "A", FULL)));
    const b = spec(section(ob("O1", "B", FULL), ob("O2", "C", FULL)));
    expectRefused(list(a, b), `evidence: O1: declared more than once (${a}, ${b})`);
    expectOk(list(a, spec(section(ob("O2", "C", FULL))), spec(NONE)), "O1\t-\tA\nO2\t-\tC\n");
  });

  it("ignores headings inside a fence", () => {
    const fence = "```\n### O9 — quoted\n\n- **Claim:** quoted\n## Evidence\n```\n";
    const p = spec(
      `## Design\n\n${fence}\n${section(ob("O1", "T", FULL), fence, ob("O2", "U", FULL))}`,
    );
    expectOk(list(p), "O1\t-\tT\nO2\t-\tU\n");
    expectOk(list(spec(`## Design\n\n${fence}\n${NONE}`)), "none\n");
  });

  it("refuses the none form beside an obligation", () => {
    const p = spec(`${NONE}\n\n${ob("O1", "T", FULL)}`);
    expectRefused(
      list(p),
      `evidence: ${p}: 'None beyond the tests.' and an obligation in one section`,
    );
  });

  it("reads a CRLF obligation", () => {
    const p = spec(section(ob("O1", "T", FULL)));
    writeFileSync(p, readFileSync(p, "utf8").replace(/\n/g, "\r\n"));
    expectOk(list(p), "O1\t-\tT\n");
  });
});
