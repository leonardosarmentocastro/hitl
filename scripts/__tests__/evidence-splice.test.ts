// scripts/__tests__/evidence-splice.test.ts
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "templates/scripts/evidence.mjs");

/** Writes `text` to a new temporary file and returns its path. */
const file = (text: string) => {
  const p = join(mkdtempSync(join(tmpdir(), "ev-splice-")), "f.md");
  writeFileSync(p, text);
  return p;
};
const splice = (body: string, block: string, needs?: string, old?: string) =>
  spawnSync(
    "node",
    [
      SCRIPT,
      "splice",
      "--body",
      file(body),
      "--block",
      file(block),
      ...(needs === undefined ? [] : ["--needs-you", file(needs)]),
      ...(old === undefined ? [] : ["--old-needs-you", file(old)]),
    ],
    { encoding: "utf8" },
  );

const BLOCK = "<!-- evidence -->\n## Evidence\n\nNEW\n<!-- /evidence -->\n";
const FOLD =
  "<details>\n<summary>For agents — skip when reviewing</summary>\n\nPlan: p.md\n\n## Review decisions\n- O9 · kept: this line is inside the fold\n\n</details>\n";
const HEAD = "## TL;DR\n\n- x\n\n## Why\n\nBecause.\n\n";
const OLD = "<!-- evidence -->\n## Evidence\n\nOLD\n<!-- /evidence -->\n\n";
const GAP = "- 🟠 Deferred: export waits for slice 5.";
const ROW = "- O1 · Title: expected 24px, measured 20px — blocked";
const NOTE =
  "- Evidence: the repair pass broke the gates and was undone — the first measurement stands.";

it("replaces only the text between the markers", () => {
  const r = splice(HEAD + OLD + FOLD, BLOCK);
  expect(r.status).toBe(0);
  expect(r.stdout).toBe(HEAD + BLOCK + "\n" + FOLD);
});

it("keeps CRLF bodies intact", () => {
  const crlf = (s: string) => s.replace(/\n/g, "\r\n");
  expect(splice(crlf(HEAD + OLD + FOLD), BLOCK).stdout).toBe(crlf(HEAD + BLOCK + "\n" + FOLD));
});

it("edits '## Needs you' on CRLF bodies: append, removal, creation", () => {
  const crlf = (s: string) => s.replace(/\n/g, "\r\n");
  const next = "- O1 · Title: expected 24px, measured 22px — still blocked\n";
  const rewrite = HEAD + `## Needs you\n\n${GAP}\n${ROW}\n\n` + OLD + FOLD;
  expect(splice(crlf(rewrite), BLOCK, next, `${ROW}\n`).stdout).toBe(
    crlf(HEAD + `## Needs you\n\n${GAP}\n${next}\n` + BLOCK + "\n" + FOLD),
  );
  const removal = HEAD + `## Needs you\n\n${ROW}\n\n` + OLD + FOLD;
  expect(splice(crlf(removal), BLOCK, "", `${ROW}\n`).stdout).toBe(
    crlf(HEAD + BLOCK + "\n" + FOLD),
  );
  expect(splice(crlf(HEAD + OLD + FOLD), BLOCK, `${ROW}\n`, "").stdout).toBe(
    crlf(HEAD + `## Needs you\n\n${ROW}\n\n` + BLOCK + "\n" + FOLD),
  );
});

it("inserts above the fold when the body has no markers", () => {
  expect(splice(HEAD + FOLD, BLOCK).stdout).toBe(HEAD + BLOCK + "\n" + FOLD);
  expect(splice("## TL;DR\n\n- x\n", BLOCK).stdout).toBe("## TL;DR\n\n- x\n\n" + BLOCK);
});

it.each([
  ["one marker only", HEAD + "<!-- evidence -->\n## Evidence\n\n" + FOLD],
  ["the section twice", HEAD + OLD + OLD + FOLD],
  ["closing first", HEAD + "<!-- /evidence -->\n<!-- evidence -->\n" + FOLD],
])("refuses unbalanced markers: %s", (_name, body) => {
  const r = splice(body, BLOCK);
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain(": evidence markers are unbalanced");
});

it("rewrites only the evidence lines", () => {
  const body = HEAD + `## Needs you\n\n${GAP}\n${ROW}\n${NOTE}\n\n` + OLD + FOLD;
  const next = "- O1 · Title: expected 24px, measured 22px — still blocked\n";
  const r = splice(body, BLOCK, next, `${ROW}\n${NOTE}\n`);
  expect(r.stdout).toBe(HEAD + `## Needs you\n\n${GAP}\n${next}\n` + BLOCK + "\n" + FOLD);
  expect(r.stdout).toContain("- O9 · kept: this line is inside the fold");
});

it("drops an evidence note even when the old lines are unknown", () => {
  const body = HEAD + `## Needs you\n\n${GAP}\n${NOTE}\n${ROW}\n\n` + OLD + FOLD;
  expect(splice(body, BLOCK, "", "").stdout).toBe(
    HEAD + `## Needs you\n\n${GAP}\n\n` + BLOCK + "\n" + FOLD,
  );
});

it("removes the section when nothing is left", () => {
  const body = HEAD + `## Needs you\n\n${ROW}\n\n` + OLD + FOLD;
  expect(splice(body, BLOCK, "", `${ROW}\n`).stdout).toBe(HEAD + BLOCK + "\n" + FOLD);
});

it("creates the section after Why when evidence now needs one", () => {
  const r = splice(HEAD + OLD + FOLD, BLOCK, `${ROW}\n`, "");
  expect(r.stdout).toBe(HEAD + `## Needs you\n\n${ROW}\n\n` + BLOCK + "\n" + FOLD);
});

it("refuses a body without Why, a block that is not one, and half the pair", () => {
  expect(splice("## TL;DR\n\n- x\n", BLOCK, `${ROW}\n`, "").stderr).toContain(
    ": no '## Why' section to place '## Needs you' after",
  );
  expect(splice(HEAD + FOLD, "## Evidence\n").stderr).toContain(": not an evidence block");
  const half = spawnSync(
    "node",
    [SCRIPT, "splice", "--body", file(HEAD), "--block", file(BLOCK), "--needs-you", file("")],
    { encoding: "utf8" },
  );
  expect(half.status).toBe(2);
  expect(half.stderr.trim()).toBe("evidence: splice: --needs-you and --old-needs-you go together");
});
