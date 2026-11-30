// scripts/__tests__/evidence-summary.test.ts
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "templates/scripts/evidence.mjs");

/** Writes a results.json for `slice` holding `obligations` and returns its path. */
const results = (slice: number, obligations: unknown[], extra = {}) => {
  const p = join(mkdtempSync(join(tmpdir(), "ev-summary-")), "results.json");
  writeFileSync(
    p,
    JSON.stringify({
      version: 1,
      feature: "settings",
      slice,
      repair: false,
      notes: [],
      obligations,
      ...extra,
    }),
  );
  return p;
};
const run = (...args: string[]) =>
  spawnSync("node", [SCRIPT, "summary", ...args], { encoding: "utf8" });

const row = (label: string, expected: string, measured: string, status: string, reason = "") => ({
  label,
  expected,
  measured,
  status,
  reason,
});
const o1 = {
  id: "O1",
  heading: "The Settings screen matches its design",
  artefacts: [],
  rows: [
    row("Page title — font size", "24px", "20px", "fail", "inside a design-system component"),
    row("Save button — height", "40px", "40px", "pass"),
  ],
};
const o2 = {
  id: "O2",
  heading: "Export works end to end",
  artefacts: [],
  rows: [
    row("CSV has a header", "yes", "no browser available", "not-measured"),
    row("CSV has 3 rows", "3", "2", "fail"),
  ],
};

it("prints one row per obligation and every non-passing row under it", () => {
  const r = run("--results", results(3, [o2]), "--results", results(2, [o1]), "--pr", "2=#12");
  expect(r.status).toBe(0);
  expect(r.stderr).toBe("");
  expect(r.stdout).toBe(
    [
      "<!-- evidence -->",
      "## Evidence",
      "",
      "| Obligation | Proved in | Rows passing |",
      "|---|---|---|",
      "| O1 — The Settings screen matches its design | #12 | 1 of 2 |",
      "| O2 — Export works end to end | slice 3 | 0 of 2 |",
      "",
      "- O1 · Page title — font size: expected 24px, measured 20px — inside a design-system component",
      "- O2 · CSV has a header: not measured — no browser available",
      "- O2 · CSV has 3 rows: expected 3, measured 2 — no reason given after one repair",
      "<!-- /evidence -->",
      "",
    ].join("\n"),
  );
});

it("ends at the table when every row passes", () => {
  const all = { ...o1, rows: [row("a", "1", "1", "pass")] };
  const r = run("--results", results(1, [all]), "--pr", "1=!7", "--pr", "9=#1");
  expect(r.stdout).toContain(
    "| O1 — The Settings screen matches its design | !7 | 1 of 1 |\n<!-- /evidence -->\n",
  );
});

it("escapes a pipe in a heading", () => {
  const r = run("--results", results(1, [{ ...o1, heading: "a | b" }]));
  expect(r.stdout).toContain("| O1 — a \\| b | slice 1 |");
});

it("shows an obligation the run did not deliver as not measured", () => {
  const r = run("--results", results(1, [{ id: "O3", heading: "h", artefacts: [], rows: [] }]));
  expect(r.status).toBe(0);
  expect(r.stdout).toContain("| O3 — h | slice 1 | not measured |\n<!-- /evidence -->\n");
});

it("refuses when no results are given", () => {
  const r = run("--pr", "1=#3");
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr.trim()).toBe("evidence: summary: no results given");
});

it.each([
  [
    () => ["--results", "/nonexistent/results.json"],
    "evidence: /nonexistent/results.json: no such file",
  ],
  [() => ["--results", results(2, [o1]), "--results", results(2, [o2])], ": slice 2 given twice"],
  [
    () => ["--results", results(1, [o1]), "--results", results(2, [o1])],
    ": O1 is already reported by slice 1",
  ],
  [
    () => ["--results", results(1, [o1]), "--pr", "1=[x](http://e)"],
    "evidence: --pr 1=[x](http://e): expected <slice>=<ref> with a ref like #12 or !12",
  ],
])("refuses %#", (args, message) => {
  const r = run(...args());
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain(message);
});

it("shares render's refusals", () => {
  const bad = results(1, [{ ...o1, heading: "x <!-- /evidence --> y" }]);
  const viaRender = spawnSync(
    "node",
    [SCRIPT, "render", "--results", bad, "--link-prefix", "https://h/"],
    { encoding: "utf8" },
  );
  const r = run("--results", bad);
  expect(r.status).toBe(2);
  expect(r.stderr).toBe(viaRender.stderr);
  expect(run("--results", results(1, [o1], { version: 2 })).status).toBe(2);
});

/** Writes a spec declaring `ids` (each `### O<N> — heading <N>`) and returns its path. */
const spec = (ids: number[]) => {
  const p = join(mkdtempSync(join(tmpdir(), "ev-summary-spec-")), "2026-01-01-x-design.md");
  const body = ids.map((n) =>
    [
      `### O${n} — heading ${n}`,
      "- **Claim:** c",
      "- **Reference:** r",
      "- **Method:** m",
      "- **Pass rule:** p",
      "- **Artefact:** a",
      "",
    ].join("\n"),
  );
  writeFileSync(p, ["# X", "", "## Proof obligations", "", ...body].join("\n"));
  return p;
};

it("gives every declared obligation without results a row that says it is not proved", () => {
  const r = run("--results", results(2, [o1]), "--pr", "2=#12", "--specs", spec([1, 2, 3]));
  expect(r.status).toBe(0);
  expect(r.stderr).toBe("");
  expect(r.stdout).toContain(
    [
      "| O1 — The Settings screen matches its design | #12 | 1 of 2 |",
      "| O2 — heading 2 | — | not proved |",
      "| O3 — heading 3 | — | not proved |",
      "",
    ].join("\n"),
  );
});

it("refuses a spec it cannot read", () => {
  const r = run("--results", results(2, [o1]), "--specs", "/nonexistent/spec.md");
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain("evidence: /nonexistent/spec.md: no such file");
});

it("lists at most 50 non-passing rows, then says how many more", () => {
  const many = Array.from({ length: 53 }, (_, k) => row(`r${k}`, "1", "2", "fail", "x"));
  const r = run("--results", results(1, [{ ...o1, rows: many }]));
  expect(r.status).toBe(0);
  const lines = r.stdout.split("\n").filter((l) => l.startsWith("- O1 · "));
  expect(lines).toHaveLength(50);
  expect(r.stdout).toContain(
    "- O1 · r49: expected 1, measured 2 — x\n… and 3 more — see the slice PRs\n<!-- /evidence -->\n",
  );
});
