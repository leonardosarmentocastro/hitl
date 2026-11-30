# Proof obligations — slice 1: declare — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A spec declares proof obligations in a `## Proof obligations` section, kinds are defined per repository in both install modes, the design conversation asks for them, and `/review-spec` checks them with a script on every round.

**Architecture:** One new dependency-free Node script, `templates/scripts/evidence.mjs`, with the subcommand `list`; it is rendered to `scripts/hitl/evidence.mjs` (installed) and `runtime/evidence.mjs` (plugin). The rules live in a new `## Proof obligations` doctrine section; `/review-spec` turns the script's refusals into MISSING triage rows; the two reviewers and the two entry commands gain their checks and the evidence pass. Kinds come from `AGENTS.md` (installed) or from `evidence-kind` project-memory facts (no-install).

**Tech Stack:** Node ESM (must run on Node 20), vitest, Markdown templates with `hitl:mode` markers.

**Spec:** `docs/superpowers/specs/2026-11-30-proof-obligations-design.md` (§1–§4, § Load-bearing lines this adds, § Delivery slices item 1)

**Owns:** A spec declares proof obligations and the spec gate checks them.
**Proves:** none
**Reviewed:** round 1 (2026-11-30) · round 2 (2026-11-30).

## Global Constraints

- Local gates, before the PR: `pnpm test`, `pnpm format:check`. Markdown is never formatted.
- TDD for behaviour only: the script, the installer lists, the fact type, the context block. Prompt and doctrine text is validated by the text pins named in each task (written first) and by a manual fixture dry run — never by a test invented for prose.
- Exit convention of `evidence.mjs`: exit 0 → result on stdout, nothing on stderr; exit 2 → one line per reason on stderr, each `evidence: <path or id>: <reason>`, nothing on stdout. Usage errors are exit 2. Every reason found in a run is printed, not only the first.
- Grammar (fixed; later slices parse the same): section = a line `## Proof obligations` up to the next line starting `## `; obligation = `### O<N> — <claim heading text>` (em dash, a space each side, `<N>` positive, no leading zero); parts = bullets `- **<Part>:** <text>` with continuation lines indented two spaces; part names `Kind`, `Claim`, `Reference`, `Method`, `Pass rule`, `Artefact`, `Tools`; kind parts `Method`, `Pass rule`, `Artefact`, `Tools`, `Applies when`, `Touches`. Lines inside a fenced block (a line starting with three backticks or `~~~`, to the next such line) are never headings, section starts, section ends or bullets. A trailing `\r` and trailing spaces are dropped from every line before matching.
- The "none" form: the first non-blank line of the section **starts with** `None beyond the tests.` (end of line or a space after it) and some non-blank text follows, on that line or a later one. (The spec's own section writes the reason on the same line, so "exactly that line" is not usable.)
- Template mode markers `<!-- hitl:mode installed -->`, `<!-- hitl:mode no-install -->`, `<!-- hitl:mode end -->`, each alone on its line, never nested. Installed text calls `node scripts/hitl/evidence.mjs`; no-install text calls `node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs"`. No-install text never contains `scripts/hitl/` or `.claude/fixtures` (`plugin-prompts.test.ts`). No text is inserted on the line right after a `<!-- hitl:knob … -->` anchor.
- Nothing durable (code, doctrine, prompts, tests) names the spec or this plan. Tests use temp directories, never `docs/superpowers/`.
- Out of this slice: `**Proves:**`, `evidence check` and `/review-plan` (slice 2); `evidence tools`, the `Tools`/`Touches` entry syntax, `/implement-stack` (whose tools check is where a stack already in progress meets the "no section" refusal), the `evidence` agent (slice 3); README examples and `commands/help.md` (slice 4). This slice stores `Tools` and `Touches` as raw text.
- File tripwire crossed (about 35 files): 14 are rendered copies and the manifest that the drift tests require beside each template; the capability is one thread (declare → check at the spec gate).
- **The refresh block** — run after every task that changes anything under `templates/` or `installer/lib.mjs`, then commit the results with the task:

  ```bash
  node --input-type=module -e 'import { THIS_REPO_CHOICES as c, renderAll } from "./installer/lib.mjs"; import { chmodSync, mkdirSync, writeFileSync } from "node:fs"; import { dirname } from "node:path"; for (const [p, f] of renderAll(".", c)) { if (p === ".hitl/review-context.md") continue; mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.content); if (f.executable) chmodSync(p, 0o755); }'
  node installer/render-plugin.mjs --plugin-root .
  rm .hitl/manifest.json
  node --input-type=module -e 'import { THIS_REPO_CHOICES as c } from "./installer/lib.mjs"; console.log(JSON.stringify(c))' > /tmp/hitl-answers.json
  node installer/adopt.mjs --repo . --plugin-root . --answers /tmp/hitl-answers.json
  pnpm test && pnpm format:check
  ```

  Expected: both gates green (`drift`, `plugin-drift`, `self-manifest` included).

## Review Focus

Each is pinned by a named test in the task that owns the parser.

1. A spec saved with CRLF line endings reads exactly as its LF twin (Task 1, "reads CRLF like LF"; Task 2, "reads a CRLF obligation").
2. A `### O1 — …` heading quoted inside a fenced block — in the section or anywhere else — is not an obligation, and a fenced `## ` line does not end the section (Task 2, "ignores headings inside a fence").
3. `## Proof obligations` quoted in a fenced block, or as inline code in the header, is not the section (Task 1, "a quoted heading is not the section").
4. The same id in two specs of the branch is refused, naming both files (Task 2, "refuses an id declared in two specs").
5. An id with a leading zero, a zero id, or a hyphen in place of the em dash is refused, naming the heading (Task 2, "refuses a heading out of form").

---

### Task 1: `evidence list` — the section and its "none" form

**Files:**
- Create: `templates/scripts/evidence.mjs` (mode 755, `#!/usr/bin/env node`, header comment listing the grammar and every message below, in the style of `templates/scripts/review-mode.sh:1-15`)
- Test: `scripts/__tests__/evidence-list.test.ts` (style of `scripts/__tests__/review-mode.test.ts:1-35`)

**Interfaces:**
- Produces (functions inside the script, reused by later subcommands): `readLines(path: string): string[]` (drops `\r` and trailing spaces); `sectionsOf(lines: string[], heading: string): { start: number; body: string[] }[]` (fence-aware; `body` has fenced lines blanked); `parseSpec(path: string): { path: string; none: boolean; obligations: Obligation[]; errors: string[] }`; `main(argv: string[]): never`. A generic option reader `readArgs(argv: string[], spec: { single: string[]; lists: string[]; flags: string[] })`: a `single` option is a `--name value` pair (repeatable); a `lists` option takes every argument up to the next argument starting `--` (later subcommands declare `--specs` and `--plans` so); a `flags` option takes no value — it is present or absent, and the argument after it is read on its own (`list` declares none; slice 3's `render --needs-you` is the first, so the form is first exercised there); the rest is positional. An option the subcommand does not know, or a `single` option without a value — it is the last argument, or the next argument starts with `--` — is that subcommand's usage error. An empty string is a value (`--name ""`), never a missing one: what it means is the subcommand's to refuse. Pinned in Task 3 ("a single option needs a value; an empty string is one"), the first task with a `single` option.
- Messages (exact; `<spec>` is the path as given on the command line):
  - M1 `evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...`
  - M2 `evidence: <spec>: no such file`
  - M3 `evidence: <spec>: no '## Proof obligations' section — add the heading and 'None beyond the tests.' with one sentence saying why`
  - M4 `evidence: <spec>: more than one '## Proof obligations' section`
  - M5 `evidence: <spec>: '## Proof obligations' holds no obligation — list them or write 'None beyond the tests.' with one sentence saying why`
  - M6 `evidence: <spec>: 'None beyond the tests.' needs one sentence saying why`
  - M16 `evidence: unknown subcommand '<name>' — the subcommands are listed at the top of evidence.mjs` — also when no subcommand is given (`<name>` empty). It stays as it is when later slices add subcommands; a subcommand's own usage error prints only that subcommand's usage line.

- [ ] **Step 1: Write the failing tests**

```ts
const SCRIPT = join(process.cwd(), "templates/scripts/evidence.mjs");
const DIR = mkdtempSync(join(tmpdir(), "evidence-list-"));
/** A spec whose text after the Goal section is `rest`; `header` goes above the first `## `. */
function spec(rest: string, header = "**Status:** draft"): string {
  const p = join(DIR, `spec-${++n}-design.md`);
  writeFileSync(p, `# T\n\n${header}\n\n## Goal\n\ng\n\n${rest}\n`);
  return p;
}
const list = (...args: string[]) => spawnSync("node", [SCRIPT, "list", ...args], { encoding: "utf8" });
function expectOk(r, stdout: string) { expect(r.stderr).toBe(""); expect(r.status).toBe(0); expect(r.stdout).toBe(stdout); }
function expectRefused(r, ...lines: string[]) { expect(r.status).toBe(2); expect(r.stdout).toBe(""); expect(r.stderr.trimEnd().split("\n")).toEqual(lines); }
const NONE = "## Proof obligations\n\nNone beyond the tests. Nothing here is checked by hand.";

it("prints none for the none form, reason on the same line or the next", () => {
  expectOk(list(spec(NONE)), "none\n");
  expectOk(list(spec("## Proof obligations\n\nNone beyond the tests.\nOnly a script changes.\n\n## Later\n\nx")), "none\n");
});
it("refuses a spec with no section, whatever its Reviewed line says", () => {
  const p = spec("## Design\n\nd", "**Reviewed:** round 1 (2026-01-01) · round 2 (2026-01-02).");
  expectRefused(list(p), `evidence: ${p}: no '## Proof obligations' section — add the heading and 'None beyond the tests.' with one sentence saying why`);
});
it("refuses an empty section and one that is neither form", () => {
  for (const body of ["## Proof obligations\n\n## Later\n\nx", "## Proof obligations\n\nTo be decided."]) {
    const p = spec(body);
    expectRefused(list(p), `evidence: ${p}: '## Proof obligations' holds no obligation — list them or write 'None beyond the tests.' with one sentence saying why`);
  }
});
it("refuses the none form without a reason, and 'None beyond the tests' without its period", () => {
  const a = spec("## Proof obligations\n\nNone beyond the tests.");
  expectRefused(list(a), `evidence: ${a}: 'None beyond the tests.' needs one sentence saying why`);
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
  expectOk(list(spec(`## Design\n\n~~~md\n## Proof obligations\n~~~\n\n${NONE}`, "**Status:** has a `## Proof obligations` section")), "none\n");
});
it("reads CRLF like LF", () => {
  const p = spec(NONE);
  writeFileSync(p, readFileSync(p, "utf8").replace(/\n/g, "\r\n"));
  expectOk(list(p), "none\n");
});
it("is a usage error without a spec, for an unknown subcommand or option", () => {
  const usage = "evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...";
  expectRefused(list(), usage);
  expectRefused(list("--bogus", "x", spec(NONE)), usage);
  expectRefused(spawnSync("node", [SCRIPT, "nope"], { encoding: "utf8" }), "evidence: unknown subcommand 'nope' — the subcommands are listed at the top of evidence.mjs");
});
it("names a missing file and still reports the other specs' reasons", () => {
  const p = spec("## Design\n\nd");
  expectRefused(list("/nope/a-design.md", p), "evidence: /nope/a-design.md: no such file", expect.stringContaining(`${p}: no '## Proof obligations' section`));
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test scripts/__tests__/evidence-list.test.ts` — Expected: FAIL, the script does not exist.

- [ ] **Step 3: Implement `main`, `readLines`, `sectionsOf` and the section half of `parseSpec` in `templates/scripts/evidence.mjs`**

`list` collects the errors of every spec, in argument order; any error → all of them on stderr, exit 2; otherwise `none\n` when every spec is in the none form. Run `pnpm exec prettier --write templates/scripts/evidence.mjs` and `chmod 755` it.

- [ ] **Step 4: Run to verify they pass** — `pnpm test scripts/__tests__/evidence-list.test.ts` → PASS.

- [ ] **Step 5: Commit** — `git add templates/scripts/evidence.mjs scripts/__tests__/evidence-list.test.ts && git commit -m "feat(evidence): list reads the proof obligations section"`

### Task 2: `evidence list` — obligations, ids and parts

**Files:**
- Modify: `templates/scripts/evidence.mjs`
- Test: `scripts/__tests__/evidence-list.test.ts`

**Interfaces:**
- Produces: `Obligation = { id: string; spec: string; heading: string; parts: Record<string, string> }` (`parts` keyed by the part name as written, values joined to one line with single spaces); stdout line `O<N>\t<kind or ->\t<heading>\n`, specs in argument order, obligations in document order.
- Produces: `readSpecs(paths: string[]): { specs: ReturnType<typeof parseSpec>[]; ids: string[]; errors: string[] }` — `parseSpec` on every path, then the cross-spec id check (M9). It takes no kinds options and reports M2–M9, M11 and M12; M10 is `list`'s own check here and moves behind kind resolution in Task 3. `ids` is every declared id, specs in argument order, empty when every spec is in the none form. `list` and Task 3's `resolveAll` start from it; slice 2's `check` calls it directly.
- Messages:
  - M7 `evidence: <spec>: 'None beyond the tests.' and an obligation in one section`
  - M8 `evidence: <spec>: heading '<the line>' is out of form — use '### O<N> — <claim>', <N> a positive integer without leading zeros`
  - M9 `evidence: O<N>: declared more than once (<spec>, <spec>)` — the files in argument order, the same path twice when one spec repeats the id
  - M10 `evidence: O<N>: missing part '<Part>'` — one line per part, in the order Claim, Reference, Method, Pass rule, Artefact; a part with empty text is missing
  - M11 `evidence: O<N>: unknown part '<name>'`
  - M12 `evidence: O<N>: part '<Part>' written twice`
- Rules: every line starting `### ` in the section (outside a fence) must match the obligation heading or is M8; `#### ` and deeper, prose lines between bullets, and anything before the first valid heading are ignored. M5 is only for a section with no `### ` line at all. Per obligation the order is M11 (document order), M12, M10. `Tools` may be absent.

- [ ] **Step 1: Write the failing tests**

```ts
const ob = (id: string, title: string, parts: Record<string, string>) =>
  `### ${id} — ${title}\n\n${Object.entries(parts).map(([k, v]) => `- **${k}:** ${v}`).join("\n")}\n`;
const FULL = { Claim: "c", Reference: "r", Method: "m", "Pass rule": "p", Artefact: "a" };
const section = (...obs: string[]) => `## Proof obligations\n\n${obs.join("\n")}`;

it("prints one line per obligation, a dash for no kind", () => {
  const p = spec(section(ob("O1", "The list filters by tag", FULL), ob("O2", "Export runs — end to end", { ...FULL, Tools: "command: node" })) + "\n## Later\n\nx");
  expectOk(list(p), "O1\t-\tThe list filters by tag\nO2\t-\tExport runs — end to end\n");
});
it("joins continuation lines and ignores prose between bullets", () => {
  const p = spec("## Proof obligations\n\n### O1 — T\n\nA note.\n\n- **Claim:** first\n  second\n- **Reference:** r\n- **Method:** m\n- **Pass rule:** p\n- **Artefact:** a\n\n#### Detail\n");
  expectOk(list(p), "O1\t-\tT\n");
});
it("refuses each missing part by name, in order", () => {
  const p = spec(section(ob("O3", "T", { Claim: "c", Method: "m", Artefact: " " })));
  expectRefused(list(p), "evidence: O3: missing part 'Reference'", "evidence: O3: missing part 'Pass rule'", "evidence: O3: missing part 'Artefact'");
});
it("refuses an unknown part and a part written twice", () => {
  const p = spec(section(ob("O1", "T", { ...FULL, Passrule: "x" }) + "- **Claim:** again\n"));
  expectRefused(list(p), "evidence: O1: unknown part 'Passrule'", "evidence: O1: part 'Claim' written twice");
});
it("refuses a heading out of form", () => {
  for (const h of ["### O01 — T", "### O0 — T", "### O1 - T", "### O1 —", "### Notes"]) {
    const p = spec(`## Proof obligations\n\n${h}\n\n- **Claim:** c`);
    expectRefused(list(p), `evidence: ${p}: heading '${h}' is out of form — use '### O<N> — <claim>', <N> a positive integer without leading zeros`);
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
  const p = spec(`## Design\n\n${fence}\n${section(ob("O1", "T", FULL), fence, ob("O2", "U", FULL))}`);
  expectOk(list(p), "O1\t-\tT\nO2\t-\tU\n");
  expectOk(list(spec(`## Design\n\n${fence}\n${NONE}`)), "none\n");
});
it("refuses the none form beside an obligation", () => {
  const p = spec(`${NONE}\n\n${ob("O1", "T", FULL)}`);
  expectRefused(list(p), `evidence: ${p}: 'None beyond the tests.' and an obligation in one section`);
});
it("reads a CRLF obligation", () => {
  const p = spec(section(ob("O1", "T", FULL)));
  writeFileSync(p, readFileSync(p, "utf8").replace(/\n/g, "\r\n"));
  expectOk(list(p), "O1\t-\tT\n");
});
```

- [ ] **Step 2: Run to verify they fail** — `pnpm test scripts/__tests__/evidence-list.test.ts` → the new tests FAIL (M5 printed, or `none`).

- [ ] **Step 3: Implement the obligation half of `parseSpec` and `parseBullets(body: string[]): { parts: Record<string, string>; twice: string[] }`, and `readSpecs` with the cross-spec id check, which `list` calls**

- [ ] **Step 4: Run to verify they pass** — same command → PASS.

- [ ] **Step 5: Commit** — `git commit -am "feat(evidence): list reads obligations and refuses malformed ones"`

### Task 3: Kinds in both install modes — `--kinds-file`, `--kinds-dir`, the `evidence-kind` fact type

**Files:**
- Modify: `templates/scripts/evidence.mjs`
- Modify: `runtime/memory.mjs:21` (`FACT_TYPES`), `:181-182` (`USAGE`)
- Modify: `runtime/context.mjs:84-103` (`briefOf`)
- Test: `scripts/__tests__/evidence-list.test.ts`, `scripts/__tests__/memory.test.ts:117-119`, `scripts/__tests__/context.test.ts:280-307`

**Interfaces:**
- Produces: `readKinds(opts: { kindsFile?: string; kindsDir?: string }): { source: string; kinds: Map<string, Record<string, string>>; errors: string[] }` — `--kinds-file`: the `### <name>` blocks under the file's `## Evidence kinds` heading (same fence and bullet rules); a missing file or heading is no kinds. `--kinds-dir`: every `*.md` directly in the directory except `MEMORY.md` whose frontmatter has `metadata.type: evidence-kind` (the format `writeFact` in `runtime/memory.mjs` writes); the kind's name is the frontmatter `name`, its parts the bullets of the body; a missing directory is no kinds. The script reads the frontmatter itself: it is copied alone into installed repositories and imports nothing.
- Produces: `resolveAll(specs: string[], opts): { obligations: Resolved[]; errors: string[] }`, `Resolved = { id, spec, heading, kind: string | null, claim, reference, method, passRule, artefact, tools: string, touches: string }` — the obligation's parts over the kind's; `tools` and `touches` raw text, `""` when absent. Every later subcommand starts from `resolveAll`.
- Produces: a `Memory: <absolute project-memory directory>` line in the hitl context block, right after the `PR shim:` line — what a no-install prompt passes to `--kinds-dir`.
- Messages:
  - M13 `evidence: O<N>: kind '<name>' is not defined in <source>` — `<source>` is the `--kinds-file` path, the `--kinds-dir` path, or `this repository (no kinds source given)`
  - M14 `evidence: <kinds file>: kind heading '<the line>' is not kebab-case`
  - M15 `evidence: <kinds source>: kind '<name>' defined more than once`
  - Both options together → M1. With a `Kind`, M10 is checked after the kind's parts are applied; `Claim` and `Reference` are never taken from a kind.

- [ ] **Step 1: Write the failing tests**

```ts
// evidence-list.test.ts
const KIND = "- **Method:** Screenshot the screen and read each element's computed style.\n- **Pass rule:** every value equal.\n- **Artefact:** before and after screenshots, one table row per element.\n- **Tools:** command: node, tool: mcp__figma__*\n- **Applies when:** any change to a screen.\n- **Touches:** next-env.d.ts\n";
const agents = (body: string) => { const p = join(mkdtempSync(join(tmpdir(), "kinds-")), "AGENTS.md"); writeFileSync(p, body); return p; };
const byKind = () => spec(section(ob("O1", "Settings matches", { Kind: "figma-match", Claim: "c", Reference: "r" })));

it("fills Method, Pass rule and Artefact from a kind in AGENTS.md", () => {
  const k = agents(`# A\n\n## Evidence kinds\n\n### figma-match\n\n${KIND}\n## Local gates\n\n### not-a-kind\n`);
  expectOk(list("--kinds-file", k, byKind()), "O1\tfigma-match\tSettings matches\n");
});
it("refuses a kind the repository does not define, naming where it looked", () => {
  const p = byKind();
  const k = agents("# A\n\n## Local gates\n");
  expectRefused(list("--kinds-file", k, p), `evidence: O1: kind 'figma-match' is not defined in ${k}`);
  expectRefused(list("--kinds-file", "/nope/AGENTS.md", p), "evidence: O1: kind 'figma-match' is not defined in /nope/AGENTS.md");
  expectRefused(list(p), "evidence: O1: kind 'figma-match' is not defined in this repository (no kinds source given)");
});
it("still needs the parts neither the obligation nor the kind gives", () => {
  const k = agents("## Evidence kinds\n\n### figma-match\n\n- **Method:** m\n");
  const p = spec(section(ob("O1", "T", { Kind: "figma-match", Claim: "c", "Pass rule": "p" })));
  expectRefused(list("--kinds-file", k, p), "evidence: O1: missing part 'Reference'", "evidence: O1: missing part 'Artefact'");
});
it("refuses a kind heading that is not kebab-case and a kind defined twice", () => {
  const k = agents(`## Evidence kinds\n\n### Figma Match\n\n${KIND}\n### a-kind\n\n${KIND}\n### a-kind\n\n${KIND}`);
  expectRefused(list("--kinds-file", k, spec(NONE)), `evidence: ${k}: kind heading '### Figma Match' is not kebab-case`, `evidence: ${k}: kind 'a-kind' defined more than once`);
});
it("reads kinds from evidence-kind facts written by the memory module, and no other fact", () => {
  const dir = mkdtempSync(join(tmpdir(), "kinds-dir-"));
  writeFact(dir, { name: "figma-match", description: "Design match", type: "evidence-kind", body: KIND });
  writeFact(dir, { name: "other-kind", description: "A quirk", type: "quirk", body: KIND });
  expectOk(list("--kinds-dir", dir, byKind()), "O1\tfigma-match\tSettings matches\n");
  const p = spec(section(ob("O1", "T", { Kind: "other-kind", Claim: "c", Reference: "r" })));
  expectRefused(list("--kinds-dir", dir, p), `evidence: O1: kind 'other-kind' is not defined in ${dir}`);
  expectRefused(list("--kinds-dir", join(dir, "absent"), p), expect.stringContaining("is not defined in"));
});
it("refuses both kinds options together", () => {
  expectRefused(list("--kinds-file", "a", "--kinds-dir", "b", spec(NONE)), "evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...");
});
it("a single option needs a value; an empty string is one", () => {
  const usage = "evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...";
  expectRefused(list(byKind(), "--kinds-file"), usage); // the last argument
  expectRefused(list("--kinds-file", "--kinds-dir", "b", byKind()), usage); // the next argument is an option, not a value
  // "" is a value: a directory that does not exist, so no kinds — a refusal of the subcommand's, not a usage error
  expectRefused(list("--kinds-dir", "", byKind()), expect.stringContaining("O1: kind 'figma-match' is not defined in"));
});

// memory.test.ts — replaces "knows four fact types"
it("knows five fact types", () => {
  expect(FACT_TYPES).toEqual(["gates", "review-context", "pr-section", "quirk", "evidence-kind"]);
});
// memory.test.ts — beside the CLI write tests: `write … --type evidence-kind` exits 0, and
// `cli("key").stdout` (the usage) contains "<gates|review-context|pr-section|quirk|evidence-kind>".

// context.test.ts — "prints the hitl context block": add
//   fact(r, "figma-match", "evidence-kind", "- **Method:** m\n");
// and in the expected block, `Memory: ${context(r).out.memoryDir}` after the `PR shim:` line and
// "### figma-match (evidence-kind)", "- **Method:** m" before "### screenshots (pr-section)".
```

- [ ] **Step 2: Run to verify they fail** — `pnpm test scripts/__tests__/evidence-list.test.ts scripts/__tests__/memory.test.ts scripts/__tests__/context.test.ts` → FAIL (unknown fact type; no `Memory:` line; M1 for `--kinds-file`).

- [ ] **Step 3: Implement `readKinds` and `resolveAll` in the script; add `"evidence-kind"` to `FACT_TYPES` and to `USAGE`; add the `Memory:` line to `briefOf`**

- [ ] **Step 4: Run to verify they pass** — same command → PASS. Then `pnpm test`: fix any other pin of the context block's exact lines the same way.

- [ ] **Step 5: Commit** — `git commit -am "feat(evidence): kinds from AGENTS.md or evidence-kind facts"`

### Task 4: The script ships in both install modes

**Files:**
- Modify: `installer/lib.mjs:107-115` (`ownedFiles`), `:344-346` (`pluginFiles`)
- Create (rendered by the refresh block): `scripts/hitl/evidence.mjs`, `runtime/evidence.mjs`; Modify: `.hitl/manifest.json`
- Test: `scripts/__tests__/lib.test.ts:49-98`, `scripts/__tests__/render.test.ts:196`

- [ ] **Step 1: Write the failing test** — in "lists every agent, command, …": add `"scripts/hitl/evidence.mjs"` to the list and change `toHaveLength(29)` to `30`, there and at `render.test.ts:196` (the manifest's file count); and add:

```ts
it("owns evidence.mjs in both forms", () => {
  expect(ownedFiles({ provider: "github", testing: [], gates: [] })).toContainEqual({
    repoPath: "scripts/hitl/evidence.mjs", template: "scripts/evidence.mjs", executable: true,
  });
  expect(pluginFiles()).toContainEqual({
    pluginPath: "runtime/evidence.mjs", template: "scripts/evidence.mjs", executable: true,
  });
});
```

- [ ] **Step 2: Run to verify it fails** — `pnpm test scripts/__tests__/lib.test.ts scripts/__tests__/render.test.ts` → FAIL (29 files; entry absent).
- [ ] **Step 3: Add the two entries** — in `ownedFiles` after `ticket.sh`; in `pluginFiles` between `runtime/pr/host.mjs` and `runtime/review-mode.sh`.
- [ ] **Step 4: Run the refresh block** — Expected: green; `scripts/hitl/evidence.mjs` and `runtime/evidence.mjs` exist, executable, byte-equal to the template.
- [ ] **Step 5: Commit** — `git add -A installer scripts runtime .hitl/manifest.json && git commit -m "feat(evidence): install evidence.mjs in both modes"`

### Task 5: The doctrine — § Proof obligations, the chain, memory, invariants

**Files:**
- Create: `scripts/__tests__/proof-obligations-prompts.test.ts` (later slices add their pins to it), `scripts/__tests__/helpers/evidence-pass.ts` (exports `QUESTIONS`, the four strings below; Task 7's tests import it too)
- Modify: `templates/HITL.md` — `:27` (chain), `:38-40` (Spec gate), `:111-126` (rationalizations), `:148-150` (where things live), `:290-354` (§ Specs and plans), a new section before `## Review gates` (`:356`), `:377-379` (`/review-spec` bullet), `:497-505` (§ Project memory), `:508-525` (invariants)
- Modify: `commands/customize.md:41-43`
- Rendered: `.hitl/HITL.md`, `doctrine/HITL.md`, `.hitl/manifest.json`

- [ ] **Step 1: Write the text pins first** — in the new test file, with `installed = renderAll(ROOT, THIS_REPO_CHOICES)`, `plugin = renderPlugin(ROOT)` and `flat = (t) => t.replace(/\s+/g, " ")`:

```ts
// helpers/evidence-pass.ts
export const QUESTIONS = [
  "1. What would you check by hand before merging this?",
  "2. For each answer: compared against what?",
  "3. Which of this repository's kinds apply?",
  "4. What must you see in the PR to stop checking by hand?",
];
const doctrines = [["installed", installed.get(".hitl/HITL.md")!.content], ["plugin", plugin.get("doctrine/HITL.md")!.content]];
for (const [form, text] of doctrines)
  it(`(${form}) the doctrine states the declaring rules`, () => {
    const t = flat(text);
    expect(text.match(/^## Proof obligations$/gm)).toHaveLength(1);
    for (const s of [...QUESTIONS, "### O1 — The Settings screen matches its design", "None beyond the tests.",
      "The section is never absent and never empty.", "Claim and Reference are always written in the obligation.",
      "It can only be APPLY or YOUR CALL — never declined.", "is always refused, whatever its `**Reviewed:**` line says",
      '"Brainstorm (ends with the evidence pass)" -> "Spec committed"',
      "The `## Proof obligations` heading of a spec, its `### O<N> —` headings and the `None beyond the tests.` line",
      "The `## Evidence kinds` heading of `AGENTS.md` and the parts of a kind, **Touches** among them"])
      expect(t).toContain(s);
  });
it("kinds live in AGENTS.md when installed and in project memory otherwise", () => {
  expect(doctrines[0][1]).toContain("under `## Evidence kinds`");
  expect(doctrines[0][1]).not.toContain("evidence-kind");
  expect(flat(doctrines[1][1])).toContain("`gates`, `review-context`, `pr-section`, `quirk`, `evidence-kind`");
  expect(flat(doctrines[1][1])).toContain("a project-memory fact of type `evidence-kind`");
});
it("/hitl:customize names the new invariants", () => {
  expect(flat(readFileSync(join(ROOT, "commands/customize.md"), "utf8"))).toContain(
    "the `## Proof obligations` heading, its `### O<N> —` headings and the `None beyond the tests.` line, the `## Evidence kinds` heading and a kind's parts");
});
```

Run `pnpm test scripts/__tests__/proof-obligations-prompts.test.ts` → FAIL.

- [ ] **Step 2: Add the new section to `templates/HITL.md`, between § Specs and plans and § Review gates**

`## Proof obligations`, with these paragraphs in this order, each carrying exactly its rule:

1. *What it is.* A proof obligation is one thing the human would otherwise check by hand, written in the spec so that an agent can check it and show the result. Obligations live in the spec's `## Proof obligations` section.
2. *The shape* — the fenced block of spec § 1, verbatim (heading `### O1 — The Settings screen matches its design` and the seven bullets with their glosses).
3. *Bullets, one rule each:* the id `O<N>` is a positive integer without leading zeros, unique across every spec on the feature branch, and a second spec continues the numbering · an obligation that names a kind takes Method, Pass rule, Artefact and Tools from it, a part written in the obligation replaces the kind's, and "Claim and Reference are always written in the obligation." · valid only if an agent that was not in the design conversation could carry it out without asking anything · a feature with nothing to show beyond its tests writes `None beyond the tests.` followed by one sentence saying why, and "The section is never absent and never empty." · ordinary unit and integration tests are not obligations; a test the human wants to *see* run is one, whose method is "run this command" and whose artefact is its result.
4. `### Kinds` — hitl ships the shape and no kinds. A kind states **Method**, **Pass rule**, **Artefact**, **Tools** and optionally **Applies when** (the standing default) and **Touches** (tracked paths the method's own tooling rewrites as a side effect), one `- **<Part>:** <text>` bullet each; Tools is a comma-separated list of `command: <name>` (a program on the PATH) and `tool: <name>` (a tool the Claude session must have). Then a mode block. Installed: kinds live in `AGENTS.md` under `## Evidence kinds`, one `### <kind-name>` (kebab-case) per kind, and nothing else is read. No-install: each kind is a project-memory fact of type `evidence-kind` named after the kind, whose body is the bullets; it reaches every command through the hitl context block; it lives on this machine, so a colleague without the same fact gets the kind refused as undefined.
5. `### The evidence pass` — after the approach is chosen and before the spec is written, the design conversation runs the evidence pass, one question at a time; the four `QUESTIONS` lines verbatim as a numbered list, the third followed by "(Every kind whose *Applies when* fits the feature is proposed; the human keeps or drops each.)"; the pass ends with the obligations played back to the human, then written into the spec; in a design session that began with a grill, the obligations the pass adds are new, not a reopening of settled decisions, and obligations the grill already settled are played back and only what they leave open is asked.
6. `### At the spec gate` — no new gate and no new document; the reviewers report MISSING (no section or an empty one, an obligation without one of its parts, a kind the repository does not define), UNCLEAR (an obligation an agent outside the conversation could not carry out without asking), UNPROVEN (a pass rule that would pass without the claim being true). A script reads the section so that nothing downstream depends on an agent's reading: mode block — installed `node scripts/hitl/evidence.mjs list`, no-install "the plugin's `evidence.mjs list`". `/review-spec` runs it on every round, before the reviewer; a refusal does not stop the review and enters the triage table as a MISSING finding, one row per reason; "It can only be APPLY or YOUR CALL — never declined."; the human answers that YOUR CALL in one of two ways: fix the obligation now, or replace the section with `None beyond the tests.` and one sentence saying why; a spec with no section "is always refused, whatever its `**Reviewed:**` line says" — the fix is two lines by hand, in one commit: the heading, and `None beyond the tests.` with a reason.

- [ ] **Step 3: Edit the existing doctrine paragraphs**

- Chain (`:27`): the node `"Brainstorm"` becomes `"Brainstorm (ends with the evidence pass)"`. The anchor line above the fence stays where it is.
- Spec gate bullet (`:38`): append "The spec's proof obligations are checked in the same loop (see § Proof obligations)."
- Rationalizations: one new row above the mode-specific rows — `| "Nothing here needs showing, so no section" | The section is never absent. Write `None beyond the tests.` and one sentence saying why. |`
- § Specs and plans: a new bullet after the `**Ticket:**` bullet — "Every spec carries a `## Proof obligations` section: its obligations, or `None beyond the tests.` and why (see § Proof obligations)."
- § Review gates, `/review-spec` bullet: append "; the proof obligations section is read by a script first, and what it refuses is a finding that cannot be declined".
- No-install only — Where things live (`:149`): "(local gates, reviewer context, PR sections, quirks, evidence kinds)". § Project memory, *Remembering*: the type list becomes `` `gates`, `review-context`, `pr-section`, `quirk`, `evidence-kind` `` and gains "(an `evidence-kind` fact is named after the kind and its body is the kind's bullets)"; *Using memory*: add "an `evidence-kind` fact defines a kind (see § Proof obligations)".
- § Load-bearing invariants, two lines appended after the `docs/superpowers/` line: "The `## Proof obligations` heading of a spec, its `### O<N> —` headings and the `None beyond the tests.` line — the evidence script, `/review-spec`." and "The `## Evidence kinds` heading of `AGENTS.md` and the parts of a kind, **Touches** among them — the evidence script."
- `commands/customize.md:41-43`: add to the enumeration, before "the `docs/superpowers/` path": "the `## Proof obligations` heading, its `### O<N> —` headings and the `None beyond the tests.` line, the `## Evidence kinds` heading and a kind's parts,".

- [ ] **Step 4: Run the refresh block** — Expected: green, the Step 1 pins included (`knob-anchors`, `old-paths`, `plugin-prompts` unchanged and green).
- [ ] **Step 5: Commit** — `git add -A templates .hitl doctrine commands scripts/__tests__ && git commit -m "feat(doctrine): proof obligations, kinds and the evidence pass"`

### Task 6: The spec gate — `/review-spec`, the two reviewers, the fixture specs

**Files:**
- Modify: `templates/claude/commands/review-spec.md` — a new `### Proof obligations` subsection after `### Ticket` (before the paragraph "In elaborate and complete mode, before applying the count below"), first line of § 1 and § 1E, § 3, § 4, § 6
- Modify: `templates/claude/agents/spec-reviewer.md:85-86` (after the DEFERRED bullet, before the `severities` anchor), `templates/claude/agents/adversarial-reviewer.md:101-103` (after its DEFERRED bullet, before `## Reviewing a slice`)
- Modify: `templates/claude/fixtures/spec-fixture-design.md`, `spec-fixture-elaborate-design.md`, `spec-fixture-complete-design.md`
- Test: `scripts/__tests__/proof-obligations-prompts.test.ts`, `scripts/__tests__/evidence-list.test.ts`
- Rendered: `.claude/commands/review-spec.md`, `.claude/agents/{spec,adversarial}-reviewer.md`, `.claude/fixtures/spec-fixture-*.md`, `commands/review-spec.md`, `agents/{spec,adversarial}-reviewer.md`, `.hitl/manifest.json`

- [ ] **Step 1: Write the failing fixture test** (behaviour: the fixtures parse) in `evidence-list.test.ts`:

```ts
it("the spec fixture declares one sound and one unsound obligation; the mode fixtures say none", () => {
  const f = (n: string) => join(process.cwd(), "templates/claude/fixtures", n);
  expectOk(list(f("spec-fixture-design.md")), "O1\t-\tFiltering by a tag shows only rows carrying it\nO2\t-\tThe tag input feels fast\n");
  expectOk(list(f("spec-fixture-elaborate-design.md"), f("spec-fixture-complete-design.md")), "none\n");
});
```

- [ ] **Step 2: Write the text pins** in `proof-obligations-prompts.test.ts`:

```ts
const specCmd = [["installed", installed.get(".claude/commands/review-spec.md")!.content], ["plugin", plugin.get("commands/review-spec.md")!.content]];
it("/review-spec runs the script with this mode's kinds source", () => {
  expect(specCmd[0][1]).toContain("node scripts/hitl/evidence.mjs list --kinds-file AGENTS.md");
  expect(specCmd[1][1]).toContain('node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" list --kinds-dir "<Memory>"');
});
for (const [form, text] of specCmd)
  it(`(${form}) a refusal is a MISSING row that cannot be declined`, () => {
    const t = flat(text);
    for (const s of ["### Proof obligations", "Run it again at the start of every round, before the reviewer is spawned.",
      "A refusal does not stop the review.", "one row per refusal line, 🔴 MISSING",
      "Its verdict is APPLY or YOUR CALL, never a DECLINE.",
      "fix the obligation now, or replace the section with `None beyond the tests.` and one sentence saying why",
      "Commit only when the script exits 0."])
      expect(t).toContain(s);
    expect(t.indexOf("### Proof obligations")).toBeLessThan(t.indexOf("## 1. Run the reviewer (cold)"));
  });
for (const a of ["spec-reviewer", "adversarial-reviewer"])
  for (const [form, text] of [["installed", installed.get(`.claude/agents/${a}.md`)!.content], ["plugin", plugin.get(`agents/${a}.md`)!.content]])
    it(`(${form}) ${a} checks the proof obligations`, () => {
      const t = flat(text);
      for (const s of ["### Proof obligations", "no `## Proof obligations` section, or an empty one",
        "a kind the repository does not define", "could not carry out without asking",
        "a pass rule that would pass without the claim being true"])
        expect(t).toContain(s);
    });
```

Run both test files → FAIL.

- [ ] **Step 3: Edit `templates/claude/commands/review-spec.md`**

- New `### Proof obligations` after `### Ticket`. It carries: the script reads the spec's `## Proof obligations` section; a mode block with the command — installed `node scripts/hitl/evidence.mjs list --kinds-file AGENTS.md "$SPEC" <every other docs/superpowers/specs/*-design.md in the working tree>`, no-install `node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" list --kinds-dir "<Memory>" "$SPEC" <the same other specs>` with "`<Memory>` is the `Memory:` line of the hitl context block"; on a dry run the copy is the only spec passed (installed block only). Exit 0 → nothing to triage from the script. Exit 2 → "A refusal does not stop the review." Keep every stderr line for step 3. "Run it again at the start of every round, before the reviewer is spawned." It also runs before the "two rounds have run" stop, whose message then lists the refusal lines. The reviewers' briefs do not change: nothing about the script's output is passed to them.
- § 1 and § 1E: a first line, "First run § 0's *Proof obligations* check again."
- § 2: after "Do not continue to triage." for a failed round, add that the kept refusal lines are printed to the human with the failure.
- § 3: a paragraph after the verdict list — the kept lines enter the table, "one row per refusal line, 🔴 MISSING", Location `§Proof obligations`, the line's reason as the finding (where the table has a `Lens` column, its value is `script`); a reviewer finding that says the same is merged into that row. "Its verdict is APPLY or YOUR CALL, never a DECLINE." APPLY when one sensible edit fixes it (a heading out of form, an id to renumber); YOUR CALL otherwise, and the human answers in one of two ways: "fix the obligation now, or replace the section with `None beyond the tests.` and one sentence saying why". A refusal line that names another spec on the branch — one of the other `docs/superpowers/specs/*-design.md` files the command passes to the script, such as a leftover spec without the section — is a triage row on that file, not on `$SPEC`: its Location is `<that spec's path> §Proof obligations` and its verdict is APPLY there — fix that spec in the same fold, in the same commit — or YOUR CALL when no one edit fixes it, as for any other row. It is never out of the call and never a DECLINE: every spec on the branch is part of the umbrella set the script reads, and ids are unique across all of them.
- § 4: before the commit, run the script again; while it still refuses, the remaining lines are the same question, asked again on the spot, not a new round. "Commit only when the script exits 0."
- § 6: the hand-back says "Spec ready for your approval" only after the script's last run exited 0.

- [ ] **Step 4: Edit the two reviewers** — a `### Proof obligations` block in each, after the finding-type list. Spec reviewer: the kinds this repository defines are (mode block) the `### <kind-name>` blocks under `## Evidence kinds` of the root `AGENTS.md` / the `(evidence-kind)` facts of the block's Project memory section; report **MISSING** — "no `## Proof obligations` section, or an empty one"; an obligation without one of its parts once its kind is applied; "a kind the repository does not define"; a `None beyond the tests.` whose reason contradicts something the spec asks a human to look at · **UNCLEAR** — an obligation an agent outside the design conversation "could not carry out without asking" · **UNPROVEN** — "a pass rule that would pass without the claim being true". Adversarial reviewer: the same three, each as a scenario — for every obligation, the implementation that makes every row pass while the claim is false (UNPROVEN), and the step of the method where an agent with only the spec must ask (UNCLEAR).

- [ ] **Step 5: Edit the fixtures** — `spec-fixture-design.md`, a section between `## Acceptance criteria` and `## Delivery slices`, no `Kind` line (a fixture must parse in any repository):
  - `### O1 — Filtering by a tag shows only rows carrying it` — sound: Claim (with the `tag` query parameter the month list returns exactly the expenses carrying that tag), Reference (a seeded month of five expenses, two tagged `travel`), Method (seed, request the month list with `tag=travel`, list the returned ids), Pass rule (a row passes when the returned ids equal the two seeded ids, no more), Artefact (the request, the returned ids and the expected ids as a table), Tools (`command: node`).
  - `### O2 — The tag input feels fast` — deliberately unsound: Claim (typing in the tag input never lags), Reference (none stated: "the current form"), Method (open the expense form and type a tag), Pass rule (a row passes when the form renders), Artefact (a screenshot of the form).
  - The elaborate and the complete fixture each gain, before `## Delivery slices`, the same two lines: `## Proof obligations` and `None beyond the tests. The receipt page is covered by the test each slice names.` (they must stay equal — `review-modes.test.ts:367`).

- [ ] **Step 6: Run the refresh block** — Expected: green, Steps 1–2 included.

- [ ] **Step 7: Manual dry runs (prompts are validated by running them)**

1. `/review-spec .claude/fixtures/spec-fixture-design.md` — expected: the script exits 0 before the reviewer is spawned; the review reports O2's pass rule as UNPROVEN (and may report its Reference as UNCLEAR) and nothing against O1's pass rule; no MISSING row from the script.
2. Copy that fixture to `.claude/fixtures/broken-obligations-design.md`, delete O2's `- **Pass rule:**` line and change `### O1 —` to `### O01 —`; run `/review-spec` on it — expected: the triage table has two 🔴 MISSING rows (`O2: missing part 'Pass rule'`; the heading out of form), each APPLY or YOUR CALL, the YOUR CALL offering exactly the two answers; nothing is committed. Delete the copy.
3. `/review-spec .claude/fixtures/spec-fixture-elaborate-design.md` — expected: the script prints `none` on round 1 and again before § 1E.

Record what each run showed in the PR body's fold; a prompt that did not behave is fixed and run again.

- [ ] **Step 8: Commit** — `git add -A templates .claude .hitl commands agents scripts/__tests__ && git commit -m "feat(review-spec): the spec gate checks the proof obligations"`

### Task 7: The evidence pass in `/hitl:brainstorming` and `/hitl:grill-me`

**Files:**
- Modify: `commands/brainstorming.md` (append after step 7, `:137-138`), `commands/grill-me.md` (the same section after step 7's paragraph, `:152-153`, above the second `grill-me:only` block; and step 3 of § The design conversation, `:171-175`)
- Test: `scripts/__tests__/brainstorming-command.test.ts`, `scripts/__tests__/grill-me-command.test.ts`

The two files are hand-written and `grill-me-command.test.ts` ("equals brainstorming.md outside the enumerated differences") compares them: the new section is byte-identical in both, outside the `grill-me:only` blocks, and does not touch either `REPLACED` string.

- [ ] **Step 1: Write the text pins**

```ts
// both test files; QUESTIONS from ./helpers/evidence-pass, flat as grill-me-command.test.ts defines it
it("runs the evidence pass after the approach is chosen and before the spec is written", () => {
  const section = flat(text.slice(text.indexOf("## The evidence pass")));
  for (const q of QUESTIONS) expect(section).toContain(q);
  expect(section).toContain("after the approach is chosen and before the spec is written");
  expect(section).toContain("one question at a time");
  expect(section).toContain("Both modes run this section");
  expect(section).toContain("`None beyond the tests.` and one sentence saying why");
});
// grill-me-command.test.ts only, in describe("the design conversation"):
it("puts the evidence pass in the hand-over", () => {
  expect(section).toContain("The brainstorm runs § The evidence pass");
  expect(section).toContain("the obligations it adds are new, not a reopening of the grill's settled decisions");
  expect(section).toContain("plays them back and asks only what they leave open");
});
```

Run `pnpm test scripts/__tests__/brainstorming-command.test.ts scripts/__tests__/grill-me-command.test.ts` → FAIL.

- [ ] **Step 2: Add `## The evidence pass` to both commands, identical text**

It carries: "Both modes run this section" — step 7, and the `mode: "installed"` branch of step 2 (the sentence "this command's own steps end here" there means steps 3 to 7, not this section). The design conversation gains one phase: "after the approach is chosen and before the spec is written", ask, "one question at a time", the four questions verbatim as a numbered list, the third with "(Every kind whose *Applies when* fits the feature is proposed; the human keeps or drops each.)". Where the kinds are: in an installed repository, the `### <kind-name>` blocks under `## Evidence kinds` of its `AGENTS.md`; otherwise the `(evidence-kind)` facts in the hitl context block's project memory. The pass ends with the obligations played back to the human, then written into the spec's `## Proof obligations` section in the doctrine's five-part shape; when the answers leave nothing to show, the section is "`None beyond the tests.` and one sentence saying why". A kind the human describes during the pass falls under step 6 (*Remembering*) where there is no install, and is theirs to add to `AGENTS.md` where there is one.

- [ ] **Step 3: Extend step 3 (*Hand over*) of `commands/grill-me.md`** — append: "The brainstorm runs § The evidence pass: the obligations it adds are new, not a reopening of the grill's settled decisions. When the summary already settles obligations, the pass plays them back and asks only what they leave open."

- [ ] **Step 4: Run the gates** — `pnpm test && pnpm format:check` → green (the drift comparison and "has exactly two grill-only blocks" included).

- [ ] **Step 5: Manual dry run** — in a scratch clone with no hitl install, run `/hitl:brainstorming add a tag filter to the month list` up to the spec: expected, after the approach is chosen, the four questions arrive one at a time, the obligations are played back, and the written spec has a `## Proof obligations` section that `node runtime/evidence.mjs list <spec>` accepts. Run `/hitl:grill-me` on the same request, settle one obligation during the grill: expected, the pass plays it back and asks only what it leaves open. Record both in the PR body's fold.

- [ ] **Step 6: Commit** — `git add commands scripts/__tests__ && git commit -m "feat(commands): the evidence pass in both entry commands"`
