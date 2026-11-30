# Proof obligations — slice 4: keep-current — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fix-up measures a slice's evidence again and replaces it in the PR, restacked slices get links to their new commits, and the umbrella PR carries a summary of every obligation.

**Architecture:** Two new subcommands of the evidence script do everything that must be exact: `summary` builds the umbrella block from the slices' `results.json` files, `splice` edits an existing PR body (the block between the markers, the evidence lines of `## Needs you`). The prompts (`/implement-stack` § Fix-up, `/umbrella-pr`, the handover agent) only say when to call them and what to do with the exit code. The PR shim is not changed: `pr.sh view <number>` already returns the body on both backends.

**Tech Stack:** Node 20+ ESM without dependencies (`templates/scripts/evidence.mjs`), vitest (`scripts/__tests__/`), Markdown prompts and doctrine rendered from `templates/`.

**Spec:** `docs/superpowers/specs/2026-11-30-proof-obligations-design.md` (§ 11, § 12; the fix-up parts of § 8 and § 14; the README examples of § 2)

**Owns:** Evidence stays current after fix-ups and is summarised in the umbrella PR.
**Proves:** none
**Reviewed:** round 1 (2026-11-30) · round 2 (2026-11-30).

## Global Constraints

- Markers are exactly `<!-- evidence -->` and `<!-- /evidence -->`, each alone on its line. The `## Evidence` heading sits inside them, in a slice body and in the umbrella body alike.
- Script convention: exit 0 → result on stdout, nothing on stderr; exit 2 → nothing on stdout, one line per reason on stderr, each `evidence: <path or id>: <reason>`. Usage errors are exit 2, one line in slice 1's form: `evidence: usage: evidence.mjs summary --results <results.json>... [--pr <slice>=<ref>]...` · `evidence: usage: evidence.mjs splice --body <file> --block <file> [--needs-you <file> --old-needs-you <file>]`. Options are read with slice 1's `readArgs` (`--results` and `--pr` repeatable single options). A file that does not exist is `evidence: <path>: no such file` (slice 1's M2).
- `summary` and `splice` load a `results.json` only through the loader slice 3 wrote for `render` (same schema refusals, same marker and `#` refusals, same `|` escaping). Never a second validator: it is slice 3's `loadResults(path)`; cells go through slice 3's `escapeCell`; one failing or unmeasured row is written by slice 3's `needsYouLine(id, row)`. An obligation with `rows: []` is valid there (the run did not deliver it) and must be shown, not dropped.
- Evidence commit message `docs(evidence): slice <N>`; folder `docs/superpowers/evidence/<feature>/slice-<N>/`; the private temporary directory, the lines that move the folder out, the guards, the one repair pass and the retry are slice 3's — this plan calls them by slice 3's labels and adds none: `## 0a. The evidence tools`, **Freeze the objective**, step **ev** with **ev1**–**ev9**; the placeholders `<HITL_TMP>`, `<S>` (`<HITL_TMP>/slice-<N>`), `<F>` (the slice's evidence folder), `<P>`, `<O>`, `<BASE>`, `<E>`; the files `<S>/previous-results.json`, `<S>/evidence.md`, `<S>/needs-you.md` and the folder `<S>/published/` (the committed evidence folder, moved there once by ev2; `<S>/published/results.json` is what the open PR's body was rendered from). The guards are slice 3's `guard commits`, `guard objective`, `guard snapshot` and `guard verify`, called as ev1, ev3 and ev6 write them; this plan adds no check of its own in shell.
- **No commit removes the evidence folder** (slice 3's rule). A fix-up moves it out of the tree uncommitted; a fix-up that changed no code moves it back and commits nothing; one that changed code ends with one `docs(evidence): slice <N>` commit.
- **The word `evidence` alone in backticks means the agent in every template** (slice 3's rule: the no-install render rewrites it to `` `hitl:evidence` ``). Prompt and doctrine text here writes "the evidence markers", `<!-- evidence -->`, `evidence.mjs` or the subcommand by name — never the bare backticked word for the script or the markers.
- Installed text calls `node scripts/hitl/evidence.mjs` and `scripts/hitl/pr.sh`; no-install text calls `node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs"` and `"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh"`, between `<!-- hitl:mode installed -->` / `<!-- hitl:mode no-install -->` / `<!-- hitl:mode end -->`, never nested.
- **Links after a restack (the decision the spec forwarded here).** Nothing relies on a commit that no branch holds. A slice body links its artefacts at the slice's own `docs(evidence): slice <N>` commit; when a rebase gives that commit a new id, the body is rendered again with the new id as soon as the rebased branch is pushed. The umbrella summary and the fix-up comment carry no artefact link, so they never need re-linking. Once a slice merges by merge commit its evidence commit is in the feature branch's history — until the feature branch is rebased on the base branch: the merged slices' evidence commits then get new ids, and no step re-links those slice PR bodies (re-linking exists only in the fix-up's restack paragraph, Task 3 item 8). That is a known gap, said in the README note (Task 5), not closed here; a squash-merged or deleted slice branch leaves the commit reachable only through the host's own reference to the PR, which hitl does not control — slice 3's link-lifetime bullet in the doctrine already says so, final as written, and this slice adds no second sentence to the doctrine. What nobody has observed yet (no slice of this stack opens a PR with an image) is written where it outlives the wipe: a short "not yet observed" note in the README's evidence section (Task 5).
- "The fix-up changed the slice's code" is a lookup: `git diff --quiet <previous tip> HEAD -- . ':(exclude)docs/superpowers'` exits 1.
- TDD for the two subcommands. Prompt, doctrine and README text is checked by the text pins (updated test-first) and the dry run in Task 6 — no test is written to make prose "TDD".
- Refresh block, run after every change under `templates/` (rendered copies, plugin copies, manifest), from the repository root:

  ```bash
  node --input-type=module -e 'import { THIS_REPO_CHOICES as c, renderAll } from "./installer/lib.mjs"; import { chmodSync, mkdirSync, writeFileSync } from "node:fs"; import { dirname } from "node:path"; for (const [p, f] of renderAll(".", c)) { if (p === ".hitl/review-context.md") continue; mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.content); if (f.executable) chmodSync(p, 0o755); }'
  node installer/render-plugin.mjs --plugin-root .
  rm .hitl/manifest.json
  node --input-type=module -e 'import { THIS_REPO_CHOICES as c } from "./installer/lib.mjs"; console.log(JSON.stringify(c))' > /tmp/hitl-answers.json
  node installer/adopt.mjs --repo . --plugin-root . --answers /tmp/hitl-answers.json
  pnpm test && pnpm format:check
  ```

  It is slice 1's refresh block, command for command: the first line writes this repository's own copies (`.claude/`, `.hitl/HITL.md`, `scripts/hitl/`), the next four are the two `AGENTS.md` refreshes, the last runs both gates. Commit the copies and the manifest with the template change.
- Local gates before every commit: `pnpm test` and `pnpm format:check`. Markdown is never formatted.
- File count: about 22 with the tests and this plan — over the 20-file tripwire because each of the four templates touched has two rendered copies that the drift tests require in the same commit.
- Nothing durable (script, prompt, doctrine, README) names the spec or a plan.

## Review Focus

1. **A PR body saved with `\r\n` line endings** (a body edited once in the host's web page): the markers and headings are still found, and every byte outside the replaced parts is kept. Pinned in Task 2 (`keeps CRLF bodies intact`).
2. **A body where a human removed one marker, or pasted the section twice**: nothing is spliced and the body is not eaten. Pinned in Task 2 (`refuses unbalanced markers`).
3. **A slice body with no markers at all** (evidence first appears in a fix-up; a PR opened before this feature): the block lands above the fold, never after `</details>`. Pinned in Task 2 (`inserts above the fold when the body has no markers`).
4. **A `## Needs you` section that mixes evidence lines with a 🟠 deferred gap**: only the evidence lines change; the section goes only when nothing is left. Pinned in Task 2 (`rewrites only the evidence lines`).
5. **The wipe has merged, or `git show` found no `results.json`**: the umbrella section keeps its last content instead of being replaced by an empty or partial one. Pinned in Task 1 (`refuses when no results are given`) and by the text pin in Task 4.

---

### Task 1: `evidence summary`

**Files:**
- Modify: `templates/scripts/evidence.mjs` (add the subcommand to the dispatch table and the usage text)
- Test: `scripts/__tests__/evidence-summary.test.ts` (create)
- Rendered: `scripts/hitl/evidence.mjs`, `runtime/evidence.mjs`, `.hitl/manifest.json`

**Interfaces:**
- Consumes (slice 3): the `results.json` shape (`version`, `feature`, `slice`, `repair`, `notes`, `obligations[].{id, heading, artefacts, rows[].{label, expected, measured, status, reason}}`); `loadResults(path)` with its refusals; `escapeCell`; `needsYouLine(id, row)`.
- Produces: `evidence summary --results <results.json>... [--pr <slice>=<ref>]...` — stdout on exit 0:

  ```
  <!-- evidence -->
  ## Evidence

  | Obligation | Proved in | Rows passing |
  |---|---|---|
  | O1 — <heading> | <ref, or "slice <N>" when no --pr names that slice> | <passing> of <total> |

  - O1 · <label>: expected <expected>, measured <measured> — <reason or "no reason given after one repair">
  - O1 · <label>: not measured — <measured>
  <!-- /evidence -->
  ```

  Table rows are ordered by obligation number. The list holds every `fail` and `not-measured` row of every obligation, in table order then file order, with no cap; when there is none, the list and the blank line before it are absent. `notes` and `repair` are not shown. An obligation with no rows (slice 3 records one so when the run did not deliver it) has `not measured` in its last cell and no line in the list. `<ref>` must match `^[#!][1-9][0-9]*$`. A `--pr` for a slice no results file has is ignored.
- Exit 2 reasons (exact text after `evidence: `): `summary: no results given` · `<path>: no such file` · `<path>: slice <N> given twice` · `<path>: O<N> is already reported by slice <M>` · `--pr <value>: expected <slice>=<ref> with a ref like #12 or !12` · every reason the loader gives.

- [ ] **Step 1: Write the failing tests**

Helpers in the file, in the style of `scripts/__tests__/review-mode.test.ts`: `results(slice, obligations, extra = {})` writes a file in slice 3's `results.json` shape into a temp directory and returns its path; `run(...args)` is `spawnSync("node", [SCRIPT, "summary", ...args], { encoding: "utf8" })` with `SCRIPT = join(ROOT, "templates/scripts/evidence.mjs")`.

```ts
const row = (label: string, expected: string, measured: string, status: string, reason = "") =>
  ({ label, expected, measured, status, reason });
const o1 = { id: "O1", heading: "The Settings screen matches its design", artefacts: [], rows: [
  row("Page title — font size", "24px", "20px", "fail", "inside a design-system component"),
  row("Save button — height", "40px", "40px", "pass") ] };
const o2 = { id: "O2", heading: "Export works end to end", artefacts: [], rows: [
  row("CSV has a header", "yes", "no browser available", "not-measured"),
  row("CSV has 3 rows", "3", "2", "fail") ] };

it("prints one row per obligation and every non-passing row under it", () => {
  const r = run("--results", results(3, [o2]), "--results", results(2, [o1]), "--pr", "2=#12");
  expect(r.status).toBe(0);
  expect(r.stderr).toBe("");
  expect(r.stdout).toBe([
    "<!-- evidence -->", "## Evidence", "",
    "| Obligation | Proved in | Rows passing |", "|---|---|---|",
    "| O1 — The Settings screen matches its design | #12 | 1 of 2 |",
    "| O2 — Export works end to end | slice 3 | 0 of 2 |", "",
    "- O1 · Page title — font size: expected 24px, measured 20px — inside a design-system component",
    "- O2 · CSV has a header: not measured — no browser available",
    "- O2 · CSV has 3 rows: expected 3, measured 2 — no reason given after one repair",
    "<!-- /evidence -->", "" ].join("\n"));
});

it("ends at the table when every row passes", () => {
  const all = { ...o1, rows: [row("a", "1", "1", "pass")] };
  const r = run("--results", results(1, [all]), "--pr", "1=!7", "--pr", "9=#1");
  expect(r.stdout).toContain("| O1 — The Settings screen matches its design | !7 | 1 of 1 |\n<!-- /evidence -->\n");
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
  [() => ["--results", "/nonexistent/results.json"], "evidence: /nonexistent/results.json: no such file"],
  [() => ["--results", results(2, [o1]), "--results", results(2, [o2])], ": slice 2 given twice"],
  [() => ["--results", results(1, [o1]), "--results", results(2, [o1])], ": O1 is already reported by slice 1"],
  [() => ["--results", results(1, [o1]), "--pr", "1=[x](http://e)"], "evidence: --pr 1=[x](http://e): expected <slice>=<ref> with a ref like #12 or !12"],
])("refuses %#", (args, message) => {
  const r = run(...args());
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain(message);
});

it("shares render's refusals", () => {
  const bad = results(1, [{ ...o1, heading: "x <!-- /evidence --> y" }]);
  const viaRender = spawnSync("node", [SCRIPT, "render", "--results", bad, "--link-prefix", "https://h/"], { encoding: "utf8" });
  const r = run("--results", bad);
  expect(r.status).toBe(2);
  expect(r.stderr).toBe(viaRender.stderr);
  expect(run("--results", results(1, [o1], { version: 2 })).status).toBe(2);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm test -- scripts/__tests__/evidence-summary.test.ts`
Expected: FAIL — every case exits 2 with the script's unknown-subcommand usage line.

- [ ] **Step 3: Implement `summary(argv: string[]): { code: 0 | 2, out: string, err: string[] }` in `templates/scripts/evidence.mjs`**

Follow the return convention the file's other subcommands already use if it differs; register it under the name `summary`. All refusals are collected before exit, one line each. The non-passing line text is slice 3's `needsYouLine(id, row)` — the function `render --needs-you` uses for a single row, which has no five-row cap.

- [ ] **Step 4: Run the tests**

Run: `pnpm test -- scripts/__tests__/evidence-summary.test.ts`
Expected: PASS.

- [ ] **Step 5: Refresh, gates, commit**

Run the Refresh block, then `pnpm test && pnpm format:check` (both green).

```bash
git add templates/scripts/evidence.mjs scripts/hitl/evidence.mjs runtime/evidence.mjs .hitl/manifest.json scripts/__tests__/evidence-summary.test.ts
git commit -m "feat(evidence): summary builds the umbrella block from the slices' results"
```

### Task 2: `evidence splice`

**Files:**
- Modify: `templates/scripts/evidence.mjs`
- Test: `scripts/__tests__/evidence-splice.test.ts` (create)
- Rendered: `scripts/hitl/evidence.mjs`, `runtime/evidence.mjs`, `.hitl/manifest.json`

**Interfaces:**
- Consumes: a block file as `render` (slice 3) or `summary` (Task 1) prints it; line files as `render --needs-you` prints them (possibly empty).
- Produces: `evidence splice --body <file> --block <file> [--needs-you <file> --old-needs-you <file>]` — stdout on exit 0 is the whole new body. Rules, in this order:
  1. Lines are compared with one trailing `\r` ignored. The body's line ending (`\r\n` if its first line break is one, else `\n`) is used for every line written. Bytes outside the parts named below are kept exactly.
  2. **Block.** `--block` must begin with the line `<!-- evidence -->` and end with the line `<!-- /evidence -->`. One opening marker followed by one closing marker in the body → the lines from one to the other, both included, become the block. No marker in the body → the block is inserted immediately before the first line that is exactly `<details>`, or at the end of the body when there is none, separated from its neighbours by exactly one blank line (a blank line already there is not doubled).
  3. **Needs you** (only with `--needs-you`; `--old-needs-you` is then required and both go together). Only the part of the body before the first `<details>` line and outside the markers is looked at. The section is the line `## Needs you` up to the next line that starts with `## `, is `<!-- evidence -->` or is `<details>`. Removed from it: every line matching `^- O[1-9][0-9]* · `, every line starting `- Evidence: ` (slice 3's notes all start so — they go even when the old lines are unknown, as after a run that stopped and lost them) and every line equal to a non-blank line of `--old-needs-you`. Then the non-blank lines of `--needs-you` are appended after its last remaining line. A section left with no non-blank line is removed with its heading, leaving one blank line. No section and at least one new line → `## Needs you`, a blank line, the lines and a blank line are inserted after the `## Why` section (before the next `## ` line, `<!-- evidence -->` or `<details>`).
- Exit 2 reasons: `<body>: evidence markers are unbalanced` (one without the other, more than one of either, or the closing one first) · `<block>: not an evidence block` · `<body>: no '## Why' section to place '## Needs you' after` · `splice: --needs-you and --old-needs-you go together` · `<path>: no such file`.

- [ ] **Step 1: Write the failing tests**

Helpers: `file(text)` writes a temp file and returns its path; `splice(body, block, needs?, old?)` runs the subcommand and returns the `spawnSync` result. Shared strings:

```ts
const BLOCK = "<!-- evidence -->\n## Evidence\n\nNEW\n<!-- /evidence -->\n";
const FOLD = "<details>\n<summary>For agents — skip when reviewing</summary>\n\nPlan: p.md\n\n## Review decisions\n- O9 · kept: this line is inside the fold\n\n</details>\n";
const HEAD = "## TL;DR\n\n- x\n\n## Why\n\nBecause.\n\n";
const OLD = "<!-- evidence -->\n## Evidence\n\nOLD\n<!-- /evidence -->\n\n";
const GAP = "- 🟠 Deferred: export waits for slice 5.";
const ROW = "- O1 · Title: expected 24px, measured 20px — blocked";
const NOTE = "- Evidence: the repair pass broke the gates and was undone — the first measurement stands.";

it("replaces only the text between the markers", () => {
  const r = splice(HEAD + OLD + FOLD, BLOCK);
  expect(r.status).toBe(0);
  expect(r.stdout).toBe(HEAD + BLOCK + "\n" + FOLD);
});

it("keeps CRLF bodies intact", () => {
  const crlf = (s: string) => s.replace(/\n/g, "\r\n");
  expect(splice(crlf(HEAD + OLD + FOLD), BLOCK).stdout).toBe(crlf(HEAD + BLOCK + "\n" + FOLD));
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
  expect(splice(body, BLOCK, "", "").stdout).toBe(HEAD + `## Needs you\n\n${GAP}\n\n` + BLOCK + "\n" + FOLD);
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
  expect(splice("## TL;DR\n\n- x\n", BLOCK, `${ROW}\n`, "").stderr)
    .toContain(": no '## Why' section to place '## Needs you' after");
  expect(splice(HEAD + FOLD, "## Evidence\n").stderr).toContain(": not an evidence block");
  const half = spawnSync("node", [SCRIPT, "splice", "--body", file(HEAD), "--block", file(BLOCK), "--needs-you", file("")], { encoding: "utf8" });
  expect(half.status).toBe(2);
  expect(half.stderr.trim()).toBe("evidence: splice: --needs-you and --old-needs-you go together");
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm test -- scripts/__tests__/evidence-splice.test.ts`
Expected: FAIL — unknown subcommand.

- [ ] **Step 3: Implement `splice(argv: string[])` in `templates/scripts/evidence.mjs`**

Same return convention and registration as `summary`. Work on an array of lines split on `\n` with the `\r` kept on each line, so untouched lines are written back byte for byte; do the Needs-you edit first, then the block, so one pass of indices is not invalidated by the other.

- [ ] **Step 4: Run the tests**

Run: `pnpm test -- scripts/__tests__/evidence-splice.test.ts`
Expected: PASS.

- [ ] **Step 5: Refresh, gates, commit**

Refresh block; `pnpm test && pnpm format:check`.

```bash
git add templates/scripts/evidence.mjs scripts/hitl/evidence.mjs runtime/evidence.mjs .hitl/manifest.json scripts/__tests__/evidence-splice.test.ts
git commit -m "feat(evidence): splice replaces the evidence in an existing PR body"
```

### Task 3: A fix-up measures again; restacked slices are re-linked

**Files:**
- Modify: `templates/claude/commands/implement-stack.md` — § Fix-up (the section from `## Fix-up` to `## Never`; lines 324–354 before slices 1–3, find it by heading)
- Modify: `templates/HITL.md` — § Pull requests (the `## Needs you` bullet) and § Proof obligations (append)
- Test: `scripts/__tests__/pr-body.test.ts`, `scripts/__tests__/plugin-prompts.test.ts`
- Rendered: `.claude/commands/implement-stack.md`, `commands/implement-stack.md`, `.hitl/HITL.md`, `doctrine/HITL.md`, `.hitl/manifest.json`

**Interfaces:**
- Consumes (slice 3, all in the same command file — read § 1 first and refer to its steps by the labels found there): the tools check (`evidence tools --specs … --plans …`, its STOPs and the session-tool lookup); the frozen objective and its STOP; ev2's lines, which move a slice's committed evidence folder to `<S>/published/` once, uncommitted, and on any later call in the same run only empty `<F>`; the brief sentence `The evidence folder <F> is absent on purpose: its files show as deleted. Do not stage, commit or restore them.`; the evidence step in full (empty folder, previous `results.json` for row labels, the `evidence` agent, the before- and after-run guards, the one repair pass, the revert on red gates, the retry, `scan`, the one `docs(evidence): slice <N>` commit and the record of its id); ev1's two calls, `guard commits --base … --head … --folder … [--recorded <sha>]...` and `guard objective --base … --head … --specs … --plans … [--kinds-file …]`, each exit 2 with one line per violation; `/review-slice`'s diff without `docs/superpowers/evidence/` and the reviewers' sentence that the folder is never a finding — the fix-up's review (`/review-slice --parent <previous tip>`) relies on both and this plan does not touch that command; `pr.sh blob-url <sha>`; `render --results … --link-prefix … [--needs-you]`.
- Consumes (this plan): `evidence splice` (Task 2).
- Produces: nothing a later task calls; Task 6 dry-runs it.

- [ ] **Step 1: Update the text pins first**

In `scripts/__tests__/plugin-prompts.test.ts`, add next to `a fix-up round always rebuilds the wipe through /hitl:umbrella-pr`:

```ts
it("a fix-up keeps a slice's evidence current", () => {
  const installed = renderAll(ROOT, THIS_REPO_CHOICES);
  for (const [text, script, shim] of [
    [rendered.get("commands/implement-stack.md")!.content, 'node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs"', '"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh"'],
    [installed.get(".claude/commands/implement-stack.md")!.content, "node scripts/hitl/evidence.mjs", "scripts/hitl/pr.sh"],
  ] as const) {
    const f = text.slice(text.indexOf("## Fix-up"), text.indexOf("## Never"));
    const i = (s: string) => f.indexOf(s);
    expect(i("§ 0a")).toBeGreaterThan(-1);
    expect(i("§ 0a")).toBeLessThan(i("git checkout -q <branch>"));
    for (const s of ["ev1", "ev2", "<S>/published/results.json", "<S>/evidence.md", "<S>/needs-you.md", "absent on purpose", 'rmdir "<F>"', 'mv "<S>/published" "<F>"',
      `${script} guard commits --base <previous tip> --head HEAD --folder docs/superpowers/evidence`, `${script} guard objective --base <previous tip> --head HEAD`,
      "git show <B>:docs/superpowers/evidence/<feature>/slice-<N>/results.json", "nothing is committed"]) expect(f).toContain(s);
    expect(i(`${script} guard commits`)).toBeGreaterThan(i("git checkout -q <branch>"));
    expect(f).not.toContain("`evidence` markers");
    expect(i("out of the tree")).toBeGreaterThan(-1);
    expect(i("out of the tree")).toBeLessThan(i("git checkout -q <branch>"));
    expect(f).toContain("whether or not the evidence is measured again");
    expect(f).toContain("':(exclude)docs/superpowers'");
    expect(f).toContain(`${script} splice`);
    expect(f).toContain(`${shim} view <number>`);
    expect(f).toContain("Evidence was measured again after this fix-up.");
    expect(f).toContain("not measured again");
    expect(i(`${shim} blob-url`)).toBeGreaterThan(-1);
    expect(f).not.toContain("The PR body is not rewritten.");
  }
});
```

In `scripts/__tests__/pr-body.test.ts`, first test, after the existing `The comment opens with a …` line (which stays): 

```ts
expect(text).toContain(
  "Nothing else in the PR body is rewritten: only the text between the evidence markers and the evidence lines of `## Needs you`.",
);
```

and in the third test: `expect(pr).toContain("In a fix-up, the same lines open the comment the fix-up posts");` and `expect(doc).toContain("A fix-up that changes a slice's code measures that slice's evidence again");`.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm test -- scripts/__tests__/plugin-prompts.test.ts scripts/__tests__/pr-body.test.ts`
Expected: FAIL on the new assertions only.

- [ ] **Step 3: Rewrite § Fix-up in `templates/claude/commands/implement-stack.md`**

Keep the existing three numbered steps, the restack paragraph and the `/umbrella-pr` paragraph; add the paragraphs below at the places named. Each carries exactly the rule stated; wording is free except the pinned strings of Step 1. Script and shim calls are written in both modes.

1. **Before the first `### Slice <N>` section — tools check.** Run § 0a with every `Spec(s):` path and the plans of the slices that have a section under `## Fix-up`: it creates `<HITL_TMP>` and applies the same kinds options, the same session-tool lookup and the same STOPs as before the first slice. In no-install text it also keeps the objective of each of those slices, `<HITL_TMP>/objective-<N>.json`, as § 0a does before the first slice — slice 3's rule: kinds in project memory are in no commit, so they are resolved once per run and never again. (Slice 3 left a fix-up run outside § 0a; this is where it enters it.) No section starts after a STOP.
2. **At the start of each section, written before step 1's `git checkout -q <branch>` line and carried out right after that checkout, before the implementer is spawned.** Record `<previous tip>` (`git rev-parse origin/<branch>`, the value step 2 already uses). When the slice's plan proves at least one obligation: run **Freeze the objective** with `<O>` and `<BASE>` both `<previous tip>` — in a fix-up the objective is taken from the slice's tip before the fix-up, not from its parent: a parent that gained plans or a spec since would stop a slice not yet rebased on it, falsely. (No-install text: **Freeze the objective** resolves nothing there — slice 3's rule — so it only records `<O>` and `<BASE>`, and the objective is the copy § 0a kept at the start of this fix-up run.) `<P>` stays the commit of the slice's parent, so ev4's "before" checkout is still the parent's. Then run **ev2**: it moves the slice's evidence folder out of the tree to `<S>/published/` and keeps `<S>/previous-results.json` — nothing is committed, the folder's files show as deleted in the working tree. The folder stays out for the implementer and for every fixer of the section, and the brief of each of them — the implementer's and every fixer's, in both review steps — carries slice 3's sentence: `The evidence folder <F> is absent on purpose: its files show as deleted. Do not stage, commit or restore them.` The review of the section is not shown the folder either way: `/review-slice` leaves `docs/superpowers/evidence/` out of its diff (slice 3).
3. **After the last fixer of the section (end of step 2) — the guard, on every fix-up, for every slice, whether or not the evidence is measured again.** Run ev1's first call with the fix-up's range:

   ```bash
   <script> guard commits --base <previous tip> --head HEAD --folder docs/superpowers/evidence $(sed 's/^/--recorded /' "<HITL_TMP>/evidence-commits")
   ```

   Exit 2 is a **STOP** that prints the script's lines: a commit of the fix-up's agents touched the evidence folder (nothing of this section is recorded yet, so any such commit is one of theirs). ev1's second call applies to the same range, for every slice too, whether or not its plan proves an obligation (slice 3's rule: a slice that proves `none` could otherwise loosen what a later slice is measured against) — `<script> guard objective --base <previous tip> --head HEAD --specs <every Spec(s): path> --plans <the plan of every row of the stack table>`, with slice 3's kinds-file option in installed text — and its exit 2 is a **STOP** too.
4. **Measure again or put back** (only for a slice whose plan proves at least one obligation; any other slice has no folder and goes to step 5). If `git diff --quiet <previous tip> HEAD -- . ':(exclude)docs/superpowers'` exits 1, the fix-up changed the slice's code: run step **ev** from ev1 to ev9, exactly as for a new slice — `<S>/previous-results.json` for its row labels, the one repair pass, the revert on red gates, the retry, the scan, `<S>/evidence.md` and `<S>/needs-you.md`. ev2 is called a second time in this section there: it finds `<S>/published/` in place, moves nothing, and only empties `<F>`. ev9's one `docs(evidence): slice <N>` commit `<E>` replaces the folder's content and is the fix-up's whole evidence record. `<S>/published/` stays until step 6. Otherwise the code did not change: put the folder back exactly as it was — nothing is committed, the branch never knew it was gone:

   ```bash
   rmdir "<F>" 2>/dev/null                              # the empty folder ev2 left; it must be empty
   [ -d "<S>/published" ] && mv "<S>/published" "<F>"   # absent when no evidence was ever committed for this slice
   git status --porcelain -- "<F>"                      # must print nothing
   ```

   A line printed by the last command — something was written into the folder, or it is not what HEAD holds — is a **STOP** naming the lines. No evidence commit is made and none is recorded. The PR body is left alone: the commit its links name is still in the branch's history.
5. **Step 3's push comes next, unchanged.** The links below need the evidence commit on the host.
6. **Replace the evidence in the PR body — only when step 4 measured again.** In `<S>`:
   `<shim> view <number>` and write its `body` field to `body.md`;
   the new block is `<S>/evidence.md` and the new lines are `<S>/needs-you.md`, as ev9 rendered them at `<E>` — they are not rendered a second time;
   `<script> render --results "<S>/published/results.json" --link-prefix x/ --needs-you` → `old-needs.md` (an empty file when there is no `<S>/published/results.json`: the slice had no evidence commit before this fix-up, or a run stopped before this one — `splice` then still removes the old row lines and `- Evidence: ` notes by their form);
   `<script> splice --body body.md --block evidence.md --needs-you needs-you.md --old-needs-you old-needs.md` → `new-body.md`; then `<shim> edit <number> --body-file new-body.md`.
   Nothing else in the PR body is rewritten: only the text between the evidence markers and the evidence lines of `## Needs you`. On `splice`'s exit 2, do not edit the body: the comment of step 7 then says `The evidence in the PR description could not be replaced (<the reason>); the current evidence follows.` and carries `<S>/evidence.md` after the Review decisions. That is never a STOP.
7. **The comment** (replaces the last two sentences of step 3). The comment opens with a `## Needs you` block when there is one — the other kinds of line as in the body, then the lines of `<S>/needs-you.md`: evidence lines come last, the one order of the section everywhere — then, when step 4 measured again, the line `Evidence was measured again after this fix-up.`, then the Review decisions.
8. **In the restack paragraph, after a restacked branch `<B>` has been force-pushed with the human's yes.** A restacked slice is not measured again. You are not on `<B>`, so its results are read from the branch, never from the working tree: `git show <B>:docs/superpowers/evidence/<feature>/slice-<N>/results.json > "<HITL_TMP>/restack-<N>.json"` (`<N>` is `<B>`'s slice number); a `git show` that fails means `<B>` has no evidence — nothing to re-link. Otherwise `<sha>` = `git log -1 --format=%H <B> -- docs/superpowers/evidence/<feature>/slice-<N>/`; render the block from that file with `--link-prefix "$(<shim> blob-url <sha>)"` (every link is built from the file's own `feature` and `slice`, not from where the copy lies), `splice` it into `<B>`'s PR body with `--block` only, `edit`. No comment is posted. A branch the human declined to push is not re-linked, and the final report names it.

- [ ] **Step 4: Amend the doctrine in `templates/HITL.md`**

- § Pull requests, the `## Needs you` bullet: keep the sentence `In a fix-up, the same lines open the comment the fix-up posts` and continue it with: the fix-up replaces, in the PR body, only the text between the evidence markers (written without backticks, or as `<!-- evidence -->`) and the evidence lines of `## Needs you` — removing the section when no line is left, creating it after `## Why` when evidence needs one.
- § Proof obligations, appended as bullets (neither inside a `<!-- hitl:knob … -->` block): (a) `A fix-up that changes a slice's code measures that slice's evidence again`, after its fixers, with the same one repair pass; (b) the evidence folder is out of the tree for the whole fix-up section — moved, never committed as removed: a fix-up that changed no code moves it back and commits nothing — its agents are told it is absent on purpose, and a commit by anyone but the orchestrator that touches it is a STOP, checked after the fixers of every fix-up; in a fix-up the objective is frozen from the slice's tip before the fix-up, not from its parent (where slice 3's bullet has a mode block for a repository without an install, the same holds here: the objective is the copy the fix-up run's own tools check kept); (c) slices restacked on a fixed-up slice are not measured again — their PR bodies are linked to their new evidence commits. How long a commit-linked artefact stays readable is already slice 3's bullet in this section; nothing is added to it here.

- [ ] **Step 5: Refresh, run the pins and the gates**

Refresh block; `pnpm test && pnpm format:check` — green, including `drift`, `plugin-drift`, `self-manifest` and `knob-anchors`.

- [ ] **Step 6: Commit**

```bash
git add templates/claude/commands/implement-stack.md templates/HITL.md .claude/commands/implement-stack.md commands/implement-stack.md .hitl/HITL.md doctrine/HITL.md .hitl/manifest.json scripts/__tests__/plugin-prompts.test.ts scripts/__tests__/pr-body.test.ts
git commit -m "feat(implement-stack): a fix-up measures the evidence again and replaces it in the PR"
```

### Task 4: The umbrella PR summarises the evidence

**Files:**
- Modify: `templates/claude/commands/umbrella-pr.md` — step 2 (the allowed headings and a new step 2b), step 4 in both modes (the "PR exists" branch)
- Modify: `templates/claude/agents/handover.md` — the `## Umbrella PR body` template and the paragraph after it
- Modify: `templates/HITL.md` — § Pull requests (one bullet) and § Proof obligations (one bullet)
- Test: `scripts/__tests__/pr-body.test.ts`
- Rendered: `.claude/commands/umbrella-pr.md`, `commands/umbrella-pr.md`, `.claude/agents/handover.md`, `agents/handover.md`, `.hitl/HITL.md`, `doctrine/HITL.md`, `.hitl/manifest.json`

**Interfaces:**
- Consumes: `evidence summary` (Task 1), `evidence splice` (Task 2); the `**Proves:**` plan header line (slice 2); `pr.sh list` records (`number`, `ref`, `head`, `state`) and the wipe's `status`, both already read in steps 1b and 2.
- Produces: the umbrella body's evidence block between the markers.

- [ ] **Step 1: Update the text pins first**

In `scripts/__tests__/pr-body.test.ts`, second test: replace the `` "`## TL;DR`, `## Why`, `## Slices` or `## Notes`" `` assertion and add:

```ts
expect(i("<!-- evidence -->")).toBeGreaterThan(i("<!-- /stack -->"));
expect(body).toContain("<!-- evidence -->\n## Evidence\n\n_No slice has measured its evidence yet._\n<!-- /evidence -->");
expect(agent).toContain("`**Proves:**` line other than `none`");
expect(cmd).toContain("`## TL;DR`, `## Why`, `## Slices`, `## Evidence` or `## Notes`");
expect(cmd).toContain("node scripts/hitl/evidence.mjs summary");
expect(cmd).toContain("node scripts/hitl/evidence.mjs splice");
expect(cmd).toContain("git show origin/<feature-branch>:docs/superpowers/evidence/<feature>/slice-<N>/results.json");
expect(cmd).toContain("leave the evidence section exactly as it is");
const plugin = renderPlugin(ROOT).get("commands/umbrella-pr.md")!.content;
expect(plugin).toContain('node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" summary');
```

(`renderPlugin` is imported from `../../installer/lib.mjs`, as `plugin-prompts.test.ts` does.) Third test: `expect(pr).toContain("The umbrella PR shows `## Evidence`");`.

- [ ] **Step 2: Run to see it fail**

Run: `pnpm test -- scripts/__tests__/pr-body.test.ts`
Expected: FAIL on the new assertions.

- [ ] **Step 3: Edit `templates/claude/agents/handover.md`**

In the `## Umbrella PR body` template, after `<!-- /stack -->` and a blank line:

```
<!-- evidence -->
## Evidence

_No slice has measured its evidence yet._
<!-- /evidence -->
```

Rule to add in the paragraph after the template: write these five lines only when at least one plan's header block has a `**Proves:**` line other than `none`; otherwise omit them. The agent never fills the section and never writes a row in it — `/umbrella-pr` does, from the measured results.

- [ ] **Step 4: Edit `templates/claude/commands/umbrella-pr.md`**

1. Step 2's heading list becomes `` `## TL;DR`, `## Why`, `## Slices`, `## Evidence` or `## Notes` ``.
2. New step **2b — the evidence summary**, in both modes, carrying these rules:
   - Skipped — leave the evidence section exactly as it is — when the wipe's `status` is `merged`.
   - `<feature>` is the handover document's basename without `.md`. For each stack-table row that has a PR (from the step 2 list), read its results into the temporary directory: a `merged` PR from the feature branch, `git show origin/<feature-branch>:docs/superpowers/evidence/<feature>/slice-<N>/results.json > <tmp>/slice-<N>.json`; any other state from the slice's own branch, `git show origin/<slice branch>:…`. A `git show` that fails means that slice has none: delete its empty file and go on.
   - No file at all → leave the evidence section exactly as it is; do not call the script. Otherwise `<script> summary --results <each file> --pr <N>=<ref>` for each row with a PR → `block.md`. Exit 2 → leave the section exactly as it is and report the reasons verbatim after the `created:` / `updated:` line; never stop for it.
   - A new body (step 2's copy): `<script> splice --body <tmp body> --block block.md`, and use its output as the body. Nothing is measured.
3. Step 3 (`--dry-run`) prints the body after 2b.
4. Step 4, "PR exists", both modes: after the stack replacement and before `edit`, run the same `splice --body <the fetched body with the stack replaced> --block block.md` when 2b produced a block; a body without evidence markers gains the block at its end. `splice`'s exit 2 → keep the body with only the stack replaced, `edit` it, and add `evidence not refreshed: <reason>` to the report. The sentence "leave every other byte untouched" now reads: every byte outside the stack markers and the evidence markers.

- [ ] **Step 5: Amend the doctrine in `templates/HITL.md`**

- § Pull requests, a new bullet before the first `<!-- hitl:knob pr-body-sections -->`: `The umbrella PR shows `## Evidence`` after its slices when the feature has proof obligations — one row per obligation with the slice PR that proved it and its rows passing out of the total, then every row still failing or unmeasured with its reason; a script builds it and nobody writes it by hand.
- § Proof obligations, one bullet: `/umbrella-pr` refreshes that summary whenever it refreshes the stack, from the slices' results on the feature branch (merged slices) or the slice's branch; once the wipe has merged the section stays as it last was; nothing is measured again.

- [ ] **Step 6: Refresh, gates, commit**

Refresh block; `pnpm test && pnpm format:check`.

```bash
git add templates/claude/commands/umbrella-pr.md templates/claude/agents/handover.md templates/HITL.md .claude/commands/umbrella-pr.md commands/umbrella-pr.md .claude/agents/handover.md agents/handover.md .hitl/HITL.md doctrine/HITL.md .hitl/manifest.json scripts/__tests__/pr-body.test.ts
git commit -m "feat(umbrella-pr): the umbrella PR summarises every obligation's evidence"
```

### Task 5: README worked examples, the agent list, the chain, `/hitl:help`

**Files:**
- Modify: `README.md` — the chain diagram (lines 62–73), step 5 of the numbered list (87–89), a new section before `## What lands in your repository` (line 160), the agents row (169), the `scripts/hitl/` row (173)
- Modify: `commands/help.md:40`

**Interfaces:**
- Consumes: the kind and obligation grammar of slice 1 (bullets `- **<Part>:** <text>`, continuation lines indented two spaces, `Tools` entries `command: <name>` / `tool: <name>`).
- Produces: nothing.

- [ ] **Step 1: Chain, lists and help**

- Diagram: under the `fixer        (applies findings)` line group, before `PR ─▶ parent branch`, add the line `evidence     (measures what the spec asked to see)` at the same indentation.
- Numbered step 5: after "a fixer applies the accepted findings," add "an evidence agent that saw none of that measures what the spec asked to be shown,".
- Agents row: append `` `evidence` `` to the list. `scripts/hitl/` row: "A small PR shim (swappable code-host backend), the wipe builder and the evidence script".
- `commands/help.md` chain line 4 becomes exactly:
  `    4. per slice: implementer → /review-slice → fixer (twice in elaborate and complete mode) → evidence (when the slice proves an obligation) → PR onto the parent`

- [ ] **Step 2: Add `## Evidence in the pull request` to `README.md`**

Three short paragraphs, then the two examples. The paragraphs say, in the README's voice: a spec lists **proof obligations** — what you would otherwise check by hand; an independent agent measures them on the finished slice and the slice PR shows the table, failing rows first in `## Needs you`; a fix-up measures again, and the umbrella PR sums up every obligation. hitl ships no kinds: a repository writes its own under `## Evidence kinds` in `AGENTS.md` (in project memory where hitl is not installed). After the two examples, the section closes with a short paragraph headed **Not yet observed** — it is the one durable place for it, and it says exactly two things to watch on the first pull request that carries an image, on each host in use: whether an image linked at its commit shows inline in the description of a private repository; and whether its URL still answers after the slice is merged, its branch deleted, and after a restack. It adds that where the image does not show, its caption is still the link, and that hitl does not control how long a host keeps a commit. It also says, as a known gap and not as something to watch for: when the feature branch is rebased on the base branch, the evidence commits of the slices already merged into it get new ids, and no step re-links those slice PR bodies — their links keep naming the old commits, readable only as long as the host keeps them. Nothing about it goes into `CHANGELOG.md`. Then, under a line "Two kinds as a repository would write them, and one obligation using each:", one fenced `markdown` block with exactly:

```markdown
## Evidence kinds

### figma-match

- **Method:** Start the app with `pnpm dev`. Open the screen the Reference names. Take a
  full-page screenshot at 1440×900 on the slice's parent ("before") and on the slice
  ("after"). Read the design frame the Reference links; for every text, button and input in
  it, record font size, font weight, colour, height, padding and gap, and read the same
  properties from the rendered element's computed styles. One row per element and property.
- **Pass rule:** A row passes when the measured value equals the frame's value exactly —
  lengths in px, colours as hex.
- **Artefact:** The before and after screenshots side by side, then the table of expected
  against measured values.
- **Tools:** command: pnpm, tool: mcp__figma__*, tool: mcp__playwright__*
- **Applies when:** any change to a screen that has a design frame.
- **Touches:** next-env.d.ts

### skill-scenario

- **Method:** Copy the sandbox the Reference names into a new temporary directory. In it, run
  `claude -p "<the prompt in the Reference>" --plugin-dir <this repository>` — a fresh
  session that has seen nothing of this one. Then compare the directory with the end state
  the Reference lists, one row per listed item.
- **Pass rule:** A row passes when the item is exactly as listed. A session that ended in an
  error fails every row, whatever the directory holds.
- **Artefact:** One table row per listed item, and the session's last message as a text file.
- **Tools:** command: claude, command: git
- **Applies when:** any change to a skill, command or agent this plugin ships.
```

and a second fenced `markdown` block with exactly:

```markdown
## Proof obligations

### O1 — The Settings screen matches its design

- **Kind:** figma-match
- **Claim:** Every element of the Settings screen has the size, spacing, type and colour of
  its design frame.
- **Reference:** https://www.figma.com/design/<file>/<name>?node-id=<frame> — the screen is
  `/settings`, signed in as the seeded demo user.

### O2 — The export skill writes the report in an empty project

- **Kind:** skill-scenario
- **Claim:** Run in a project that has never used it, `/export-report` leaves one report file
  and changes nothing else.
- **Reference:** Sandbox `fixtures/empty-project`. Prompt: `/export-report last-month`. End
  state: `reports/last-month.md` exists; its first line is `# Report — last month`;
  `git status --porcelain` lists that file and no other.
```

- [ ] **Step 3: Check the examples against the script**

Save the two blocks to a temp `AGENTS.md` and a temp spec (the spec is the second block alone), and write a temp plan whose header block has `**Proves:** O1, O2`. Run `node templates/scripts/evidence.mjs list --kinds-file <tmp AGENTS.md> <tmp spec>`.
Expected: exit 0, stdout `O1\tfigma-match\tThe Settings screen matches its design` and `O2\tskill-scenario\tThe export skill writes the report in an empty project`.

`list` prints neither `Tools` nor `Touches` (since slice 3 it refuses a malformed `Tools` entry, and it checks no `Touches` path), so also run slice 3's `node templates/scripts/evidence.mjs tools --kinds-file <tmp AGENTS.md> --specs <tmp spec> --plans <tmp plan>`.
Expected: exit 0; `O1` has `tools` `command` `pnpm`, `tool` `mcp__figma__*`, `tool` `mcp__playwright__*` and `touches` `["next-env.d.ts"]`; `O2` has `command` `claude` and `command` `git` and `touches` `[]`; `sessionTools` is the two `mcp__…*` names. `missingCommands` depends on the machine and is not judged. A refusal from either command means the example is wrong: fix the README, not the script.

- [ ] **Step 4: Gates and commit**

`pnpm test && pnpm format:check` (the README and `commands/help.md` are not rendered; no refresh).

```bash
git add README.md commands/help.md
git commit -m "docs(readme): evidence in the pull request, with two worked kinds"
```

### Task 6: Dry run

**Files:** none committed; scratch under `.claude/fixtures/scratch/` and a temporary directory.

**Interfaces:**
- Consumes: the fixture slice 3 added for the evidence agent (one row planted to fail) and its `results.json`; everything above.

- [ ] **Step 1: The body edit, by hand, on the fixture**

With the fixture's `results.json`: `render` → `block.md` and `needs.md`; write a slice body by hand from the template in § 1e with a 🟠 line under `## Needs you`; `splice` it; change one row of a copy of the results to `pass`, render and `splice` again with the first `needs.md` as `--old-needs-you`. Expected: `diff` between the two bodies shows only the block and the one evidence line; the 🟠 line and the fold are identical.

- [ ] **Step 2: `/umbrella-pr --dry-run`**

On a scratch branch pushed nowhere, commit the `results.json` slice 3's dry run left in `.claude/fixtures/scratch/evidence-fixture/slice-1/` under `docs/superpowers/evidence/evidence-fixture/slice-1/`, with a handover document named `evidence-fixture.md` whose umbrella body has the placeholder. Run `/umbrella-pr --dry-run`. Expected: the printed body has one evidence block after the stack block, the planted row listed under the table with `no reason given after one repair`, and `slice 1` in "Proved in" (no PR exists). Delete the folder and run again: the placeholder is printed unchanged.

- [ ] **Step 3: A cold read of § Fix-up**

Give a fresh agent only the rendered `.claude/commands/implement-stack.md` and a made-up handover `## Fix-up` with one slice that proves `O1` and one restack line; ask it to list, in order, the commands it would run. Expected order: tools check (§ 0a) → previous tip → freeze the objective at the previous tip → folder out to `<S>/published/` (ev2, no commit) → implementer, told the folder is absent on purpose → review and fixers, told the same → guard (`guard commits`, then `guard objective`) → diff lookup → evidence step (ev1–ev9, one evidence commit) → push → view, render the old lines, splice, edit → comment → rebase → (ask before force-push) → blob-url, render, splice, edit for the restacked slice → `/umbrella-pr`. Ask it the same for a slice whose fix-up changed no code. Expected: after the diff lookup, `rmdir`, `mv "<S>/published" "<F>"`, the `git status` check — no evidence step, no commit, no body edit. A `git commit` that removes or restores the evidence folder anywhere in either list is a failure. Any step missing or out of order is a wording fix in Task 3's paragraphs, followed by the Refresh block and the gates.

- [ ] **Step 4: Final gates**

Run: `pnpm test && pnpm format:check`
Expected: both green; `git status` shows nothing uncommitted and no scratch file tracked.
