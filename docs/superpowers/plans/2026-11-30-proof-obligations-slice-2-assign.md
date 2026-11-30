# Proof obligations — slice 2: assign — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every proof obligation of a feature's spec is assigned to exactly one slice plan through a `**Proves:**` header line, and the plan gate refuses any other assignment.

**Architecture:** `evidence check` is a second subcommand of slice 1's `templates/scripts/evidence.mjs`: it reads the obligation ids with slice 1's spec reader and the `**Proves:**` line of each plan's header block, and refuses anything but one plan per obligation. `/review-plan` runs it before every reviewer round and once more before the handover; the plan reviewer, the implementer and the doctrine each gain the matching rule.

**Tech Stack:** Node ESM (no dependencies), vitest spawning the script on temp directories, Markdown templates rendered by `installer/lib.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-30-proof-obligations-design.md` — § 5, the `**Proves:**` rule of § 14, and the `**Proves:**` entry of "Load-bearing lines this adds".

**Owns:** Every proof obligation is assigned to exactly one slice plan, checked at the plan gate.
**Proves:** none
**Reviewed:** round 1 (2026-11-30) · round 2 (2026-11-30).

## Global Constraints

- Stacked on slice 1, which already provides: `templates/scripts/evidence.mjs` with `list`, its `ownedFiles()` / `pluginFiles()` entries (`scripts/hitl/evidence.mjs`, `runtime/evidence.mjs`), the spec reader `readSpecs(paths)` (no kinds), the option reader `readArgs`, the prompt-pin file `scripts/__tests__/proof-obligations-prompts.test.ts`, and a `## Proof obligations` section in `templates/HITL.md`. Nothing here recreates them; no installer list changes, so the owned-file count pinned in `lib.test.ts` and `render.test.ts` stays at slice 1's 30.
- Exit convention: exit 0 → result on stdout, nothing on stderr. Exit 2 → one line per reason on stderr, each `evidence: <path or id>: <reason>`, nothing on stdout. Usage errors are exit 2.
- `check` takes no kinds options and resolves no kinds: it needs ids only. An undefined kind or a missing part stays `list`'s refusal (spec gate) and `tools`' (slice 3).
- Header block = the lines before the first line starting `## `. Only it is read for `**Proves:**`.
- The stack table (`slice | plan | branch | parent | status | owns`) and `templates/claude/agents/handover.md` do not change.
- Installed prompt text calls `node scripts/hitl/evidence.mjs`; no-install text calls `node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs"`. Mode markers stand alone on their lines and never nest.
- Nothing durable (script, prompt, doctrine) references the spec or the plans of this feature.
- TDD covers the script. Prompt and doctrine text is checked by text pins (the style of `ticket.test.ts` "the doctrine defines the Ticket line…") written before the edit into slice 1's `scripts/__tests__/proof-obligations-prompts.test.ts` (no parallel pin file), and by the fixture dry run in Task 4 — never by a test of the prose's meaning.
- Line numbers below are the feature branch's before slice 1; find each place by the quoted text.
- File-count tripwire: this slice touches about 24 files because each of five templates has two or three rendered copies; nine files are edited by hand.
- **Refresh** — run from the repository root after any change under `templates/`, before the gates:

  ```bash
  node --input-type=module -e 'import { THIS_REPO_CHOICES as c, renderAll } from "./installer/lib.mjs"; import { chmodSync, mkdirSync, writeFileSync } from "node:fs"; import { dirname } from "node:path"; for (const [p, f] of renderAll(".", c)) { if (p === ".hitl/review-context.md") continue; mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.content); if (f.executable) chmodSync(p, 0o755); }'
  node installer/render-plugin.mjs --plugin-root .
  rm .hitl/manifest.json
  node --input-type=module -e 'import { THIS_REPO_CHOICES as c } from "./installer/lib.mjs"; console.log(JSON.stringify(c))' > /tmp/hitl-answers.json
  node installer/adopt.mjs --repo . --plugin-root . --answers /tmp/hitl-answers.json
  pnpm test && pnpm format:check
  ```

  It is slice 1's refresh block, command for command: the first line writes this repository's own copies (`.claude/`, `.hitl/HITL.md`, `scripts/hitl/`), the next four are the two `AGENTS.md` refreshes, the last runs both gates. Commit the copies and the manifest with the template change.
- Gates, before every commit: `pnpm test` and `pnpm format:check` (Markdown is never formatted).

### Refusal lines this slice defines (exact)

| Id | stderr line |
|---|---|
| R1 | `evidence: O<N>: no plan proves it` |
| R2 | `evidence: O<N>: proved by more than one plan — <plan>, <plan>` (plans in argument order) |
| R3 | `evidence: <plan>: proves O<N>, which no spec declares` |
| R4 | `evidence: <plan>: no '**Proves:**' line in its header block — add '**Proves:** none' or the ids this slice proves` |
| R5 | `evidence: <plan>: malformed '**Proves:**' value '<value>' — use 'none' or ids like 'O1, O2'` |
| R6 | `evidence: <plan>: more than one '**Proves:**' line in its header block` |
| R7 | `evidence: <path>: no such file` (slice 1's M2 wording, for a plan as for a spec) |
| R8 | `evidence: usage: evidence.mjs check --specs <spec>... --plans <plan>...` |

Rules: every reason is reported, not only the first. Order: spec refusals, then plan lines (R3–R7) in argument order, then R1/R2 by id number. A spec the reader refuses prints the reader's own lines, and then only R5–R7 are added (assignment cannot be judged). R1 is reported only when every plan's line was read (no R4, R5, R6). `<value>` in R5 is the text after `**Proves:**`, trimmed. A plan that names an id while every spec says `None beyond the tests.` is R3.

## Review Focus

1. A plan saved with Windows line endings (`\r\n`) — its `**Proves:** O1` is read as `O1`, not refused as malformed. (Task 2)
2. The same id twice on one line (`O1, O1`) — refused as R5, never counted as one proof or as two plans. (Task 2)
3. Two `**Proves:**` lines in one header block — refused as R6; the first does not silently win. (Task 2)
4. `none` mixed with ids (`none, O1`), a leading zero (`O01`) or a lower-case id (`o1`) — R5 each, with the value quoted so the human sees what was read. (Task 2)
5. Two specs on the branch, one `None beyond the tests.` and one with obligations, and a plan without the line — R4: the "reads as none" allowance needs *every* spec to say none. (Task 2)

---

### Task 1: `evidence check` — one plan per obligation

**Files:**
- Modify: `templates/scripts/evidence.mjs` (add the subcommand; the header comment gains its usage and the R-lines it prints)
- Create: `scripts/__tests__/evidence-check.test.ts`
- Refreshed: `scripts/hitl/evidence.mjs`, `runtime/evidence.mjs`, `.hitl/manifest.json`

**Interfaces:**
- Consumes (slice 1): `readSpecs(paths: string[]): { specs; ids: string[]; errors: string[] }` — the ids every spec declares (empty when every spec is in the `None beyond the tests.` form) or the reader's refusal lines (slice 1's M2–M9, M11, M12), with no kinds options; `readArgs` with `--specs` and `--plans` declared as list options; the subcommand dispatch, whose unknown-subcommand line (M16) does not change here.
- Produces: `evidence.mjs check --specs <spec>... --plans <plan>...` — exit 0, stdout one line per plan in argument order, `<plan path as given>\t<ids joined by "," in the order written, or none>`; exit 2 with lines R1–R8. Internally `readProves(planPath: string): { ids: string[] | null; errors: string[] }` (`null` = no line, `[]` = `none`) and `check(specPaths: string[], planPaths: string[]): { lines: string[]; errors: string[] }`. Task 2 extends `readProves` and adds `planProves` — the one copy of the rule for a plan without the line, which slice 3's `tools` calls too; Task 4 and slices 3–4 call the subcommand.

- [ ] **Step 1: Write the failing tests** in `scripts/__tests__/evidence-check.test.ts` (imports and temp-dir setup as `review-mode.test.ts`):

```ts
const SCRIPT = join(ROOT, "templates/scripts/evidence.mjs");
const NONE = "None beyond the tests. Nothing to show.";
const ob = (n: number) =>
  `### O${n} — Claim ${n}\n\n- **Claim:** c.\n- **Reference:** r.\n- **Method:** m.\n- **Pass rule:** p.\n- **Artefact:** a.\n`;
// spec(null) writes no section; plan("") writes no Proves line
function spec(section: string | null): string; // "# S\n\n## Goal\n\ng\n" + (section === null ? "" : `\n## Proof obligations\n\n${section}\n`) + "\n## Non-goals\n\nx\n"
function plan(header: string, body = "body", eol = "\n"): string; // `# P\n\n**Owns:** x.\n${header}\n\n## Task 1\n\n${body}\n`, "\n" replaced by eol
const run = (specs: string[], plans: string[]) =>
  spawnSync("node", [SCRIPT, "check", "--specs", ...specs, "--plans", ...plans], { encoding: "utf8" });
function expectOk(r, lines: string[]) {
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  expect(r.stdout.trim().split("\n")).toEqual(lines);
}
function expectRefused(r, messages: string[]) {
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr.trim().split("\n")).toHaveLength(messages.length);
  for (const m of messages) expect(r.stderr).toContain(m);
}

describe("evidence check", () => {
  it("prints each plan's ids when every obligation is proved once", () => {
    const s = spec(ob(1) + ob(2) + ob(3));
    const a = plan("**Proves:** O1, O3"), b = plan("**Proves:** O2"), c = plan("**Proves:** none");
    expectOk(run([s], [a, b, c]), [`${a}\tO1,O3`, `${b}\tO2`, `${c}\tnone`]);
  });
  it("reads ids spread over two specs", () => {
    const a = plan("**Proves:** O1"), b = plan("**Proves:** O2");
    expectOk(run([spec(ob(1)), spec(ob(2))], [a, b]), [`${a}\tO1`, `${b}\tO2`]);
  });
  it("refuses an obligation no plan proves", () => {
    expectRefused(run([spec(ob(1) + ob(2))], [plan("**Proves:** O1")]), ["evidence: O2: no plan proves it"]);
  });
  it("refuses an obligation two plans prove", () => {
    const a = plan("**Proves:** O1"), b = plan("**Proves:** O1");
    expectRefused(run([spec(ob(1))], [a, b]), [`evidence: O1: proved by more than one plan — ${a}, ${b}`]);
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
    expectRefused(run([spec(ob(1))], [a]), [`evidence: ${a}: proves O9, which no spec declares`, "evidence: O1: no plan proves it"]);
  });
  it("passes a spec refusal through and judges no assignment", () => {
    const s = spec(null);
    expectRefused(run([s], [plan("**Proves:** O1")]), [`evidence: ${s}: no '## Proof obligations' section`]);
  });
  it("refuses a missing plan file", () => {
    expectRefused(run([spec(NONE)], [join(DIR, "absent.md")]), [`evidence: ${join(DIR, "absent.md")}: no such file`]);
  });
  it("refuses a call without --plans or without --specs", () => {
    const usage = "evidence: usage: evidence.mjs check --specs <spec>... --plans <plan>...";
    expectRefused(spawnSync("node", [SCRIPT, "check", "--specs", spec(NONE)], { encoding: "utf8" }), [usage]);
    expectRefused(spawnSync("node", [SCRIPT, "check", "--plans", plan("**Proves:** none")], { encoding: "utf8" }), [usage]);
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm test evidence-check`
Expected: FAIL — every test exits 2 with slice 1's unknown-subcommand line (M16), or status differs.

- [ ] **Step 3: Implement `readProves(planPath)` and `check(specPaths, planPaths)` in `templates/scripts/evidence.mjs` and dispatch `check`**

Signatures and return shapes as in Interfaces. In this task `readProves` accepts exactly `**Proves:** none` or `**Proves:** O<N>(, O<N>)*` on a header-block line and returns `ids: null` otherwise-absent; R4–R6 arrive in Task 2. Until then a plan without a readable line (`ids: null`) is a plan that proves nothing: `check` prints `<plan>\tnone` for it and judges the assignment as if the line said `none`, so R1 follows for an id no other plan proves. Task 2 replaces exactly that with `planProves`. Argument parsing is slice 1's `readArgs` with `--specs` and `--plans` as list options; either list empty, a positional argument or an unknown option → R8.

- [ ] **Step 4: Run the tests and see them pass**

Run: `pnpm test evidence-check`
Expected: PASS (10 tests).

- [ ] **Step 5: Refresh, run the gates, commit**

Run the Refresh, then `pnpm test` and `pnpm format:check` — both green (`drift`, `plugin-drift`, `self-manifest` included).

```bash
git add templates/scripts/evidence.mjs scripts/hitl/evidence.mjs runtime/evidence.mjs scripts/__tests__/evidence-check.test.ts .hitl/manifest.json
git commit -m "feat(evidence): check that one plan proves each obligation"
```

### Task 2: Reading the `**Proves:**` line

**Files:**
- Modify: `templates/scripts/evidence.mjs` (`readProves`, and `planProves` — the handling of a plan without the line, which `check` calls)
- Modify: `scripts/__tests__/evidence-check.test.ts`
- Refreshed: `scripts/hitl/evidence.mjs`, `runtime/evidence.mjs`, `.hitl/manifest.json`

**Interfaces:**
- Consumes: Task 1's `readProves`, `check`, and the test helpers `spec`, `plan`, `ob`, `NONE`, `run`, `expectOk`, `expectRefused`.
- Produces: the final reading rules of the line, which the doctrine (Task 3) states in words: surrounding whitespace, a trailing `\r`, spaces around commas and one trailing period are ignored; `none` and ids are case-sensitive; a plan without the line reads as `none` only when every spec reads as none.
- Produces, for `check` here and for slice 3's `tools` (one copy of the rule, never inlined in a subcommand): `planProves(planPath: string, everySpecNone: boolean): { ids: string[]; errors: string[] }` — `readProves`, then a plan without the line (`ids: null`) becomes `ids: []` when `everySpecNone` is true and R4, word for word, otherwise; R5 and R6 pass through. `everySpecNone` is the caller's reading of the specs: `readSpecs` (or slice 1's `resolveAll`) found no obligation in any spec and refused none.

- [ ] **Step 1: Write the failing tests** — add to the `describe`, one red-green cycle per test, in this order:

```ts
it("refuses a plan without the line when a spec has obligations", () => {
  const a = plan("");
  expectRefused(run([spec(ob(1))], [a]), [
    `evidence: ${a}: no '**Proves:**' line in its header block — add '**Proves:** none' or the ids this slice proves`,
  ]); // one line: R1 for O1 is not added while a plan's line is unread
});
// a pin, not a red-green cycle: it passes on arrival (Task 1 already reads a plan without the line as proving nothing)
// and holds the "every spec says none" half of the rule once planProves owns it
it("reads a plan without the line as none when every spec says none", () => {
  const a = plan(""), b = plan("**Proves:** none");
  expectOk(run([spec(NONE), spec(NONE)], [a, b]), [`${a}\tnone`, `${b}\tnone`]);
});
it("refuses a plan without the line when only one of two specs says none", () => {
  const a = plan(""), b = plan("**Proves:** O1");
  expectRefused(run([spec(NONE), spec(ob(1))], [a, b]), [`evidence: ${a}: no '**Proves:**' line in its header block`]);
});
it("does not count a line quoted below the first ##", () => {
  const quoted = plan("", "**Proves:** O1");
  expectOk(run([spec(NONE)], [quoted]), [`${quoted}\tnone`]);
  expectRefused(run([spec(ob(1))], [quoted]), [`evidence: ${quoted}: no '**Proves:**' line in its header block`]);
});
it("ignores spaces, one trailing period and Windows line endings", () => {
  const a = plan("**Proves:**   O1 ,O2. "), b = plan("**Proves:** none."), c = plan("**Proves:** O3", "body", "\r\n");
  expectOk(run([spec(ob(1) + ob(2) + ob(3))], [a, b, c]), [`${a}\tO1,O2`, `${b}\tnone`, `${c}\tO3`]);
});
for (const value of ["O1 and O2", "o1", "O01", "none, O1", "O1, O1", "None", "O1,", ""])
  it(`refuses the malformed value '${value}'`, () => {
    const a = plan(`**Proves:** ${value}`);
    expectRefused(run([spec(ob(1) + ob(2))], [a]), [
      `evidence: ${a}: malformed '**Proves:**' value '${value}' — use 'none' or ids like 'O1, O2'`,
    ]);
  });
it("refuses two lines in one header block", () => {
  const a = plan("**Proves:** O1\n**Proves:** none");
  expectRefused(run([spec(ob(1))], [a]), [`evidence: ${a}: more than one '**Proves:**' line in its header block`]);
});
```

- [ ] **Step 2: Run each new test and see it fail before its change**

Run: `pnpm test evidence-check`
Expected: FAIL — the new test only (wrong exit, or a missing R4/R5/R6 line). One test is the exception, marked in Step 1: "reads a plan without the line as none when every spec says none" passes on arrival, because Task 1 reads such a plan as proving nothing whatever the specs say; it is kept as a pin and no failure is invented for it. ("refuses an id when every spec says none" is R3, which Task 1 already prints: it is Task 1's test.)

- [ ] **Step 3: Extend `readProves(planPath): { ids: string[] | null; errors: string[] }`, add `planProves(planPath, everySpecNone)` and call it from `check`, in `templates/scripts/evidence.mjs`**

`readProves` returns R5/R6 in `errors`; `planProves` turns `ids: null` into `[]` (printed as `none`) when `everySpecNone` is true — `readSpecs` found no obligation in any spec and no spec was refused — and into R4 otherwise; `check` calls it for every plan and withholds R1 while any plan has R4, R5 or R6. The rule lives in `planProves` alone: slice 3's `tools` calls the same function.

- [ ] **Step 4: Run the tests and see them pass**

Run: `pnpm test evidence-check`
Expected: PASS (all of Task 1's and Task 2's).

- [ ] **Step 5: Refresh, run the gates, commit**

Run the Refresh, then `pnpm test` and `pnpm format:check` — both green.

```bash
git add templates/scripts/evidence.mjs scripts/hitl/evidence.mjs runtime/evidence.mjs scripts/__tests__/evidence-check.test.ts .hitl/manifest.json
git commit -m "feat(evidence): read the Proves line of a plan's header block"
```

### Task 3: Doctrine, invariants and the implementer's rule

**Files:**
- Modify: `templates/HITL.md` — § Specs and plans (after the `**Owns:**` bullet, lines 325–330), slice 1's `## Proof obligations` section (append), § Load-bearing invariants (after the `**Owns:**` line, 514)
- Modify: `templates/claude/agents/implementer.md:54-58` (the **Plan edits** bullet)
- Modify: `commands/customize.md:41-42` (hand-written, not a template)
- Modify: `scripts/__tests__/proof-obligations-prompts.test.ts` (slice 1's pin file)
- Refreshed: `.hitl/HITL.md`, `doctrine/HITL.md`, `.claude/agents/implementer.md`, `agents/implementer.md`, `.hitl/manifest.json`

**Interfaces:**
- Consumes (slice 1): the `## Proof obligations` section of `templates/HITL.md`, outside any mode block. Tasks 1–2: the reading rules and what `check` refuses.
- Produces: the doctrine paragraphs the plan reviewer and `/review-plan` (Task 4) rely on; the invariant line `The `**Proves:**` header line of a slice plan`.

- [ ] **Step 1: Write the failing text pins** — added to slice 1's `scripts/__tests__/proof-obligations-prompts.test.ts`, which already defines `installed`, `plugin`, `ROOT` and `flat`:

```ts
it("the doctrine defines the line, its rules and names it load-bearing, in both modes", () => {
  for (const doc of [installed.get(".hitl/HITL.md")!.content, plugin.get("doctrine/HITL.md")!.content]) {
    const specs = doc.slice(doc.indexOf("## Specs and plans"), doc.indexOf("## Review gates"));
    expect(specs).toContain("`**Proves:**`");
    const po = doc.slice(doc.indexOf("\n## Proof obligations"));
    const section = po.slice(0, po.indexOf("\n## ", 1));
    for (const s of ["exactly one slice", "the slice after which its claim is true", "read as `**Proves:** none`", "measured only in the slice that proves it", "The stack table does not change"])
      expect(section).toContain(s);
    const inv = doc.slice(doc.indexOf("## Load-bearing invariants"));
    expect(inv).toContain("The `**Proves:**` header line of a slice plan");
    expect(inv).toContain("The stack-table columns `slice | plan | branch | parent | status | owns`");
  }
  expect(readFileSync(join(ROOT, "commands/customize.md"), "utf8")).toContain("the `**Proves:**` line");
});
it("the implementer may not edit the line", () => {
  for (const text of [installed.get(".claude/agents/implementer.md")!.content, plugin.get("agents/implementer.md")!.content])
    expect(text).toContain("never its `**Proves:**` line");
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm test proof-obligations-prompts`
Expected: FAIL on `**Proves:**` missing from § Specs and plans and from the implementer.

- [ ] **Step 3: Edit `templates/HITL.md`** — all three places outside mode blocks, command names unprefixed (the render prefixes them):

  1. § Specs and plans, a new bullet directly after the `**Owns:**` bullet. It must carry: every slice plan declares `**Proves:**` in its header block — the ids of the proof obligations that slice demonstrates, comma separated, or `none`; only the header block is parsed, so a line quoted inside a task body is ignored; a pointer to § Proof obligations.
  2. `## Proof obligations`, appended after slice 1's declaring rules, one bullet per rule:
     - Every obligation is proved by exactly one slice: the slice after which its claim is true.
     - A script checks it: `evidence check` refuses an obligation no plan proves, one two plans prove, an id no spec has, a plan without the line, and a value that is not `none` or ids. `/review-plan` runs it before the reviewer on every round and once more before the handover; as at the spec gate, a refusal does not stop the review and enters the triage table, one row per reason; it can only be APPLY or YOUR CALL — never declined — and the handover does not run while the script refuses.
     - When a spec says `None beyond the tests.`, every plan says `**Proves:** none`. When every spec says so, a plan without the line is read as `**Proves:** none`, so a stack already in progress needs only the spec's one-time edit.
     - `**Proves:**` is not one of the plan edits the implementer may make: which slice proves an obligation is a design decision.
     - The stack table does not change. Whoever needs a slice's obligations reads the plan.
     - An obligation is measured only in the slice that proves it. A later slice that changes the same screen does not measure it again — an accepted gap, the price of not re-measuring the finished branch.
  3. § Load-bearing invariants, directly after the `**Owns:**` line: ``- The `**Proves:**` header line of a slice plan — `evidence check`, run by `/review-plan`, and the plan reviewer.``

- [ ] **Step 4: Edit the implementer and `commands/customize.md`**

  - `templates/claude/agents/implementer.md`, **Plan edits** bullet: after "its `Owns:` line, or clarify a task without changing any acceptance criterion", add the exclusion with the pinned words "never its `**Proves:**` line" and its reason (which obligations a slice proves is a design decision), so that a wanted change to it falls under the existing `blocked: plan needs a design change — <what>` sentence. Nothing else in the bullet changes.
  - `commands/customize.md` § 1: add "the `**Proves:**` line, " after "the `**Owns:**` line, ".

- [ ] **Step 5: Refresh, run the gates, commit**

Run the Refresh, then `pnpm test` (the pins, `plugin-drift`'s "keeps the load-bearing invariants identical" and `knob-anchors` green) and `pnpm format:check`.

```bash
git add templates/HITL.md .hitl/HITL.md doctrine/HITL.md templates/claude/agents/implementer.md .claude/agents/implementer.md agents/implementer.md commands/customize.md scripts/__tests__/proof-obligations-prompts.test.ts .hitl/manifest.json
git commit -m "docs(doctrine): the Proves line of a slice plan"
```

### Task 4: The plan gate runs the check; the reviewer reports it; fixtures

**Files:**
- Modify: `templates/claude/commands/review-plan.md` — § 1 (lines 59–80), § 3 (91–94), § 4 (109–116), § 6 (129–131)
- Modify: `templates/claude/agents/plan-reviewer.md:61-81` (a paragraph after the finding-type list, before the `severities` knob marker at 83)
- Modify: `templates/claude/fixtures/plans/2026-09-06-spec-fixture-slice-1-schema.md`, `…-slice-2-api.md`, `templates/claude/fixtures/slice/2026-09-06-slice-fixture-slice-1-tag-export.md`
- Modify: `scripts/__tests__/proof-obligations-prompts.test.ts` (the two prompt pins), `scripts/__tests__/evidence-check.test.ts` (the fixture test, which runs the script)
- Refreshed: `.claude/commands/review-plan.md`, `commands/review-plan.md`, `.claude/agents/plan-reviewer.md`, `agents/plan-reviewer.md`, the three `.claude/fixtures/` copies, `.hitl/manifest.json`

**Interfaces:**
- Consumes: `evidence.mjs check --specs <spec>... --plans <plan>...` and lines R1–R8 (Tasks 1–2); the doctrine rules (Task 3). Slice 1: `templates/claude/fixtures/spec-fixture-design.md`, whose `## Proof obligations` section the script accepts and which declares `O1` (sound: filtering the month list by a tag) and `O2` (deliberately unsound) — the fixture plans name that spec; and `/review-spec`'s sentences for a script refusal, reused word for word: "A refusal does not stop the review.", "Its verdict is APPLY or YOUR CALL, never a DECLINE.", "Commit only when the script exits 0."
- Produces: `/review-plan` never hands over while `check` refuses — slice 3's `evidence tools` and frozen objective start from plans that passed it.

- [ ] **Step 1: Write the failing text pins** — the first two tests go into `proof-obligations-prompts.test.ts`, the third (it runs the script, with that file's `run`, `spec` and `ob`) into `evidence-check.test.ts`:

```ts
it("/review-plan runs the check before the reviewer and before the handover, in both modes", () => {
  const cases = [
    [installed.get(".claude/commands/review-plan.md")!.content, "node scripts/hitl/evidence.mjs check --specs $SPECS --plans $PLANS"],
    [plugin.get("commands/review-plan.md")!.content, 'node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" check --specs $SPECS --plans $PLANS'],
  ];
  for (const [text, call] of cases) {
    const first = text.indexOf(call);
    expect(first).toBeGreaterThan(text.indexOf("## 1. Run the reviewer"));
    expect(first).toBeLessThan(text.indexOf("Spawn `"));
    expect(text.indexOf(call, text.indexOf("## 6. Hand back"))).toBeGreaterThan(-1);
    expect(text).toContain("Proof-obligation check:");
    for (const s of ["A refusal does not stop the review.", "Its verdict is APPLY or YOUR CALL, never a DECLINE.", "Commit only when the script exits 0."])
      expect(flat(text)).toContain(s);
  }
});
it("the plan reviewer checks the line in both modes", () => {
  for (const text of [installed.get(".claude/agents/plan-reviewer.md")!.content, plugin.get("agents/plan-reviewer.md")!.content])
    for (const s of ["`**Proves:**`", "Proof-obligation check:", "the slice after which its claim is true"]) expect(text).toContain(s);
});
it("every fixture plan carries the line in its header block", () => {
  const dir = join(ROOT, "templates/claude/fixtures");
  const plans = ["plans/2026-09-06-spec-fixture-slice-1-schema.md", "plans/2026-09-06-spec-fixture-slice-2-api.md", "slice/2026-09-06-slice-fixture-slice-1-tag-export.md"].map((f) => join(dir, f));
  const r = run([spec(ob(1))], plans);
  expect(r.stderr).not.toContain("no '**Proves:**' line");
  expect(r.stderr).toContain("proves O9, which no spec declares");
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm test proof-obligations-prompts evidence-check`
Expected: FAIL — the call is absent from both renders; the fixture plans have no line.

- [ ] **Step 3: Edit `templates/claude/commands/review-plan.md`** (step numbers stay; "→ step 1 for round 2" must keep re-running the check)

  1. § 1, after the `OUT=` block and before the first `Spawn` block: a paragraph "Check the proof-obligation assignment first, on every round", then the call in two mode blocks, each a `bash` fence — installed `node scripts/hitl/evidence.mjs check --specs $SPECS --plans $PLANS`, no-install `node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" check --specs $SPECS --plans $PLANS` — then, outside the blocks: exit 0 → keep its stdout; exit 2 → "A refusal does not stop the review." Keep every stderr line for step 3; the reviewer still runs.
  2. § 1, both spawn briefs (installed and no-install): one more sentence before "Reply with at most three lines." — `Proof-obligation check: <the script's output lines, or its refusal lines>.`
  3. § 3 Triage, a paragraph **Script refusals**, built as `/review-spec`'s is: the kept lines enter the table, one row per refusal line, 🔴, Location the plan's `**Proves:**` line (`§Proof obligations` for a line naming a spec), the line's reason as the finding (this table has no `Lens` column; where `/review-spec`'s has one, its value is `script`); a reviewer finding that says the same is merged into that row. Type MISSING for "no plan proves it" and for a plan without the line, CONFLICTS for any other line naming a plan or an id; a line naming a spec is a spec gap and follows **Bubble-up**. "Its verdict is APPLY or YOUR CALL, never a DECLINE." — fixing the `**Proves:**` lines (or the spec) is the only way out.
  3b. § 4 Fold in, before the commit: run the call again; while it still refuses, the remaining lines are the same question, asked again on the spot, not a new round. "Commit only when the script exits 0."
  4. § 6, first, before "run the handover now": run the same call again (same two mode blocks); exit 2 → print its lines, treat it as an accepted, unresolved blocker — no handover, stop and say the human must resolve it. In a fixture dry run the call takes the scratch copies' paths.

- [ ] **Step 4: Edit `templates/claude/agents/plan-reviewer.md`** — one paragraph **Proof obligations**, outside mode blocks, carrying:

  - Read the `## Proof obligations` section of each spec and the `**Proves:**` line of each plan's header block (the lines between the `#` title and the first `##`; a line quoted lower does not count).
  - MISSING — an obligation no plan proves; a plan without the line while a spec declares obligations.
  - CONFLICTS — an obligation two plans prove; an id no spec declares, including any id when every spec says `None beyond the tests.`; an obligation assigned to a slice that is not the slice after which its claim is true (the claim is not yet true when that slice merges, or was already true after an earlier one).
  - The brief's `Proof-obligation check:` lines are the script's reading: report each refusal under its type as 🔴, never drop one, and do not contradict the script about what a line says.

- [ ] **Step 5: Add the line to the fixture plans**, directly under each `**Owns:**` line: `**Proves:** none` in `…-slice-1-schema.md` and in `slice/…-slice-1-tag-export.md`; `**Proves:** O1, O9` in `…-slice-2-api.md`. Against slice 1's fixture spec this plants exactly two defects: `O9`, an id no spec has (R3), and `O2`, which no plan proves (R1). `O1` is assigned soundly — the API slice is the one after which filtering by a tag is true.

- [ ] **Step 6: Refresh, then run the gates**

Run the Refresh, then `pnpm test` (pins, `plugin-prompts` "names no installed-only source", `drift`, `plugin-drift`, `self-manifest` green) and `pnpm format:check`.

- [ ] **Step 7: Fixture dry run (manual; record the outcome in the commit body)**

In a session in this repository: `/review-plan` on the explicit set `.claude/fixtures/spec-fixture-design.md` and `.claude/fixtures/plans/*.md`. Expected: the script runs on the scratch copies before `plan-reviewer` is spawned; the triage table holds a 🔴 CONFLICTS row for `proves O9, which no spec declares` and a 🔴 MISSING row for `O2: no plan proves it`, each APPLY or YOUR CALL, and no row from the script about the fixture spec itself (slice 1's fixture parses); the reviewer's file reports the same; after the rows are applied in the scratch copy round 2 runs the script again; nothing is committed and the scratch copy is deleted. Then, by hand: `scripts/hitl/evidence.mjs check --specs docs/superpowers/specs/*-design.md --plans docs/superpowers/plans/*-proof-obligations-slice-*.md` exits 0 and prints `none` for all four plans.

- [ ] **Step 8: Commit**

```bash
git add templates/claude .claude/commands/review-plan.md .claude/agents/plan-reviewer.md .claude/fixtures commands/review-plan.md agents/plan-reviewer.md scripts/__tests__/evidence-check.test.ts scripts/__tests__/proof-obligations-prompts.test.ts .hitl/manifest.json
git commit -m "feat(review-plan): check which slice proves each obligation before the reviewer"
```
