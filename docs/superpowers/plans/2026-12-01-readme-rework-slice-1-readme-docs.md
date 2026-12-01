# README rework — slice 1: readme-docs — Implementation Plan

**Owns:** The new README, the five docs pages, the two drawings with their scripts, the `AGENTS.md` line and the docs test.
**Proves:** O1, O2, O3, O4, O5
**Reviewed:** round 1 (2026-12-01) · round 2 (2026-12-01).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 345-line README with a map of about 120 lines, five TL;DR-first docs
pages and two animated drawings, guarded by one test file.

**Architecture:** Three tasks, each test-first in `scripts/__tests__/docs.test.ts`: the
drawings and their scripts; the docs pages and the link reader; the README and its tables.
Nothing under `templates/`, `commands/`, `agents/`, `installer/` or `runtime/` changes, so
neither the manifest nor the plugin render needs refreshing.

**Tech Stack:** Markdown, hand-generated SVG with CSS animation, Node 20+ ESM scripts, vitest
(`pnpm test` runs `vitest run --config scripts/vitest.config.ts`, which includes
`scripts/__tests__/**/*.test.ts`), Prettier at `printWidth: 100`.

**Spec:** `docs/superpowers/specs/2026-12-01-readme-rework-design.md` — read it in full
first; this plan does not repeat its outline of the README or its table of docs pages.

## Global Constraints

- Local gates, both green before the PR opens: `pnpm test` and `pnpm format:check`.
- Markdown is never formatted. `.mjs` and `.ts` files are: run `pnpm exec prettier --write`
  on every file you create or change under `.github/art/` and `scripts/__tests__/`.
- README: about 120 lines, hard ceiling 150. Nine parts, in the spec's order, nothing else.
- Every docs page: `## TL;DR` is its first `##` heading, with at most five one-line bullets.
- hitl ships commands and agents. Never write "skills" for them.
- No real company's logo or trademark in a drawing.
- The drawings are plain SVG with CSS animation and no `<script>`.
- TDD: each task's failing test is written and seen to fail before its files are written.
- The slice branch keeps the `docs/` prefix.
- 18 paths change (10 created, 3 modified, 5 deleted), 20 with the spec and this plan: at the
  tripwire. Justification: it is one capability — the drawings have no test of their own
  beyond reproduction, so splitting them off would cut below the thinness floor (spec, "My
  calls": one slice, not two).

## Review Focus

Each line is pinned by a test named in the task that owns it.

1. A link inside a fenced code block (the examples in `docs/evidence.md`) must not be
   checked as a link — Task 2.
2. A heading inside a fenced code block (`## Evidence kinds` in an example) must not count
   as an anchor — Task 2.
3. A link to a directory (`commands/`) resolves when the directory exists, and a missing
   file, directory or anchor is reported — Task 2, "reports what does not resolve, and only
   that".
4. An HTML `<img src>` (the centred logo) is checked like a Markdown link — Task 2.
5. A word such as `help` or `evidence` in README prose must not count as a listed command
   or agent: only first cells of the three tables do — Task 3.

---

### Task 1: The drawings and their scripts

**Files:**
- Create: `.github/art/logo.mjs` (from `.github/logo-drafts/gen-b-cuphead.mjs`)
- Create: `.github/art/how-it-works.mjs` (from `.github/logo-drafts/gen-how-it-works.mjs`)
- Create: `.github/art/logo.svg`, `.github/art/how-it-works.svg` (written by the scripts)
- Delete: `.github/logo-drafts/` (all four files)
- Test: `scripts/__tests__/docs.test.ts` (new)

**Interfaces:**
- Produces: `node .github/art/logo.mjs [outDir]` writes `<outDir>/logo.svg`;
  `node .github/art/how-it-works.mjs [outDir]` writes `<outDir>/how-it-works.svg`. `outDir`
  defaults to the script's own directory (`import.meta.dirname`). Each writes that one file
  and nothing else, and prints nothing.

- [ ] **Step 1: Write the failing test**

```ts
// scripts/__tests__/docs.test.ts
// The README, the docs pages and the drawings: what would otherwise rot silently.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("the drawings", () => {
  for (const name of ["logo", "how-it-works"]) {
    it(`${name}.mjs reproduces its committed SVG byte for byte`, () => {
      const out = mkdtempSync(join(tmpdir(), "hitl-art-"));
      const r = spawnSync("node", [join(ROOT, `.github/art/${name}.mjs`), out]);
      expect(r.status).toBe(0);
      expect(r.stdout.toString()).toBe("");
      expect(readdirSync(out)).toEqual([`${name}.svg`]);
      expect(readFileSync(join(out, `${name}.svg`), "utf8")).toBe(read(`.github/art/${name}.svg`));
    });
    it(`${name}.svg holds still under reduced motion and carries no script`, () => {
      const svg = read(`.github/art/${name}.svg`);
      expect(svg).toContain("@media (prefers-reduced-motion:reduce)");
      expect(svg).not.toContain("<script");
    });
  }
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test -- docs.test.ts`
Expected: 4 failures, each for a missing file under `.github/art/`.

- [ ] **Step 3: Move the two scripts and cut them down to one output each**

`git mv` each draft script to its new name. In each, replace everything from
`const out = process.argv[2];` to the end of the file with: resolve
`const out = process.argv[2] ?? import.meta.dirname;` and one
`writeFileSync(join(out, "<name>.svg"), svg)`. Remove the preview-page (`screen.html`)
output, the second argument of the logo script, and imports that become unused. Update each
file's header comment: it is no longer a throwaway spike; say what it draws and how to run it.

- [ ] **Step 4: Add the reduced-motion still to `logo.mjs`**

Give the first of the eight frame groups a second class, `cf0`. Append to the `<style>`:

```css
@media (prefers-reduced-motion:reduce){.cf{animation:none}.cf0{visibility:visible}}
```

- [ ] **Step 5: Add the reduced-motion still to `how-it-works.mjs`**

The still shows every act at its end state (spec, "The drawings", *Reduced motion*). Rules:

- `during(...wins)` takes a trailing options object `{ still: boolean }`, default `false`.
  `from(p)` passes `{ still: true }`. Collect each generated class with its flag.
- The one `during` call that is also part of the still: the lane pill inside `LANES.map` —
  pass `{ still: l === LANES[2] }`, so only the "complete" lane is lit.
- `slide(...)` records its class with its end offset.
- Frame cyclers: the first group of every `hw-c` cycle and of every `hw-i` pair gets a second
  class, `hw-c0` / `hw-i0`.
- After the four `dims` rectangles are built (they call `during` too) and immediately before
  the `svg` template, push one rule to `css` — it must be the last rule, because
  `[class^="hw-"]` and `.hw-oN` have the same specificity:

```js
css.push(
  `@media (prefers-reduced-motion:reduce){` +
    `[class^="hw-"]{animation:none}` +
    `[class^="hw-o"]{opacity:0}` +
    stills.map((c) => `.${c}{opacity:1}`).join("") +
    slides.map(([c, dx, dy]) => `.${c}{transform:translate(${dx}px,${dy}px)}`).join("") +
    `.hw-c0,.hw-i0{visibility:visible}}`,
);
```

  `stills` holds the classes flagged `still: true`; `slides` the slide classes. Elements keep
  exactly one class in their `class` attribute, except the frame groups, whose attribute
  starts with `hw-c` or `hw-i` — keep that order so `[class^="hw-"]` matches them.
- Result to check by eye in Step 7: no act dimmed; the spec written; only the "complete"
  lane lit, the other two not; the findings table full; the findings sorted into the trays;
  the spec stamped; the three slices stacked; no lamp lit on any sign; no speech bubble;
  no slice on the wheel; lever pulled; the three PRs, the umbrella, the seated human and both
  stamps present; the notes sheet beside the typewriter; the letter on the agent's desk.

- [ ] **Step 6: Format, generate, delete the drafts**

```bash
pnpm exec prettier --write .github/art/logo.mjs .github/art/how-it-works.mjs
node .github/art/logo.mjs && node .github/art/how-it-works.mjs
git rm -r -q .github/logo-drafts
```

- [ ] **Step 7: Look at both stills and both loops**

```bash
for f in logo how-it-works; do
  google-chrome --headless=new --no-sandbox --force-prefers-reduced-motion \
    --window-size=900,1120 --screenshot=/tmp/$f-still.png "file://$PWD/.github/art/$f.svg"
done
```

Read both PNGs: each must match Step 4 / Step 5's description. Then open each SVG in headless
Chrome without the flag and confirm a drawing is visible (not only the background). The
moving look must be unchanged from the drafts: apart from the added `@media` rule and the
added `cf0` / `hw-c0` / `hw-i0` classes, `git diff --no-index` between the old draft SVG (from
`git show HEAD:.github/logo-drafts/<file>`) and the new SVG shows no other difference.

- [ ] **Step 8: Run the test and see it pass**

Run: `pnpm test -- docs.test.ts` — Expected: 4 passed.
Run: `pnpm format:check` — Expected: all files formatted.

- [ ] **Step 9: Commit**

```bash
git add .github/art scripts/__tests__/docs.test.ts
git commit -m "docs(art): the logo and how-it-works drawings, reproducible from their scripts"
```

---

### Task 2: The five docs pages and the link reader

**Files:**
- Create: `docs/how-it-works.md`, `docs/install-into-repo.md`, `docs/evidence.md`,
  `docs/updating.md`, `docs/developing.md`
- Modify: `scripts/__tests__/docs.test.ts`
- Modify: `scripts/__tests__/review-modes.test.ts:344-352`

**Interfaces:**
- Produces, in `docs.test.ts` (not exported): `PAGES: string[]` — `README.md` plus every
  `docs/*.md` (not `docs/superpowers/`), repo-relative; `outsideFences(md: string): string` —
  the text with every fenced code block's lines blanked; `links(md: string): string[]` — every
  Markdown link target and every `<img src>` value outside fences; `anchors(md: string):
  Set<string>` — the GitHub slug of every heading outside fences; `brokenIn(md: string, dir:
  string): string[]` — the links of that text that do not resolve from the absolute directory
  `dir`; `broken(page: string): string[]` — `brokenIn` of that page's text and directory.
  `outsideFences` also blanks inline code spans (text between backticks on one line), so link
  syntax quoted in backticks is not a link; `anchors` reads headings from text whose fences
  are blanked but whose inline code is kept, since a heading may contain backticks.

- [ ] **Step 1: Write the failing tests**

Append to `docs.test.ts`. The reader is tested on inline text first, then run on the pages.

```ts
describe("the link reader", () => {
  const md = [
    "# Title", "", "[a](docs/x.md#the-part) ![i](pic.svg) [ext](https://e.com) [m](mailto:a@b.c)",
    '<p align="center"><img src=".github/art/logo.svg" alt="x" /></p>',
    "```markdown", "## Not a heading", "[nope](missing.md)", "```",
    "## `/hitl:init` — what it writes!",
  ].join("\n");
  it("reads Markdown links and image sources, outside fences only", () => {
    expect(links(md)).toEqual([
      "docs/x.md#the-part", "pic.svg", "https://e.com", "mailto:a@b.c", ".github/art/logo.svg",
    ]);
  });
  it("slugs headings the way GitHub does, outside fences only", () => {
    expect([...anchors(md)]).toEqual(["title", "hitlinit--what-it-writes"]);
  });
  it("does not read link syntax quoted in inline code", () => {
    expect(links("a `[<label>](<url>)` line and [real](a.md)")).toEqual(["a.md"]);
  });
  it("reports what does not resolve, and only that", () => {
    const dir = mkdtempSync(join(tmpdir(), "hitl-links-"));
    writeFileSync(join(dir, "a.md"), "# A\n\n## Real part\n");
    mkdirSync(join(dir, "sub"));
    const page = [
      "## Local", "[1](a.md) [2](a.md#real-part) [3](sub/) [4](#local)",
      "[5](https://e.com) [6](mailto:a@b.c)",
      "[7](gone.md) [8](a.md#no-such-part) [9](nosuch/) [10](#nowhere)",
    ].join("\n");
    expect(brokenIn(page, dir)).toEqual(["gone.md", "a.md#no-such-part", "nosuch/", "#nowhere"]);
  });
});

describe("the pages", () => {
  it("there are five docs pages", () => {
    expect(PAGES.filter((p) => p.startsWith("docs/")).sort()).toEqual([
      "docs/developing.md", "docs/evidence.md", "docs/how-it-works.md",
      "docs/install-into-repo.md", "docs/updating.md",
    ]);
  });
  for (const page of PAGES)
    it(`${page} has no broken relative link or anchor`, () => {
      expect(broken(page)).toEqual([]);
    });
  for (const page of PAGES.filter((p) => p.startsWith("docs/")))
    it(`${page} opens with a TL;DR of at most five bullets`, () => {
      const text = outsideFences(read(page));
      const first = text.match(/^## .*$/m)?.[0];
      expect(first).toBe("## TL;DR");
      const body = text.split("## TL;DR")[1].split(/^## /m)[0];
      const bullets = body.split("\n").filter((l) => /^- /.test(l));
      expect(bullets.length).toBeGreaterThan(0);
      expect(bullets.length).toBeLessThanOrEqual(5);
    });
});
```

Rules for `broken(page)`: skip a link that starts with `http://`, `https://` or `mailto:`.
Split the rest at the first `#`. An empty path means the page itself. Resolve the path
against the page's directory; it resolves when a file **or a directory** exists there. An
anchor is checked only when the target is a `.md` file, against `anchors()` of that file.
Slug rule: lowercase the heading text, drop every character that is not a letter, digit,
space, hyphen or underscore, then turn each space into a hyphen.

In `review-modes.test.ts`, repoint the README assertions (keep the `commands/help.md` ones):

```ts
  it("the docs describe three modes", () => {
    expect(read("docs/how-it-works.md")).toContain("three modes");
    expect(read("docs/how-it-works.md")).toContain("**complete**");
  });

  it("/hitl:help and the docs mention elaborate mode", () => {
    expect(read("commands/help.md")).toContain("elaborate");
    expect(read("docs/how-it-works.md")).toContain("elaborate");
  });
```

- [ ] **Step 2: Run and see them fail**

Run: `pnpm test -- docs.test.ts review-modes.test.ts`
Expected: `docs.test.ts` fails to collect with `ReferenceError: PAGES is not defined` (it is
read while the tests are being declared), so none of its tests run, Task 1's included; in
`review-modes.test.ts` the two repointed tests fail on the missing `docs/how-it-works.md`.

- [ ] **Step 3: Write `PAGES`, `outsideFences`, `links`, `anchors`, `brokenIn`, `broken` in `docs.test.ts`**

Declare them above the first `describe` that uses them. Run `pnpm test -- docs.test.ts`:
the reader tests and Task 1's pass; "there are five docs pages" fails with `[]`.

- [ ] **Step 4: Write the five pages**

Content and sources: the spec's table under "docs pages". Take the text from today's
`README.md` (`git show origin/main:README.md`), tightened, not rewritten from memory. Rules:

- `## TL;DR` first, at most five one-line bullets; then short `##` sections.
- `docs/how-it-works.md` must contain the strings `three modes`, `**simple**`,
  `**elaborate**` and `**complete**`, the with/without comparison, the who-decides table, the
  first-feature walk-through and the five ideas. It embeds `../.github/art/how-it-works.svg`
  once, under the TL;DR.
- `docs/evidence.md` keeps both fenced examples whole (the kinds block and the obligations
  block) and the "Not yet observed" paragraph.
- `docs/install-into-repo.md` has three sections after the TL;DR: `/hitl:init` and `--adopt`;
  the table of what lands; "Plugin mode and installed mode" (memory on the machine, code
  hosts, the wipe PR, `/hitl:cleanup`, `/hitl:merge-stack`).
- `docs/updating.md`: auto-update, manual update commands followed by "then start a new
  session or run `/reload-plugins`", `/hitl:diff`, `/hitl:customize`, `/hitl:help`.
- `docs/developing.md`: the three commands, the drift rule, one paragraph on
  `.github/art/` ("edit the script, run it, commit script and SVG together; the look is
  checked by eye"), and a link to `../AGENTS.md` for the manifest and releases.
- A page states a workflow rule once and links to `../.hitl/HITL.md` for the rest.
- Every page ends with a one-line link back to `../README.md`.

- [ ] **Step 5: Run and see them pass**

Run: `pnpm test` — Expected: all green (the old README still satisfies its own tests).
Run: `pnpm format:check` — Expected: all files formatted.

- [ ] **Step 6: Commit**

```bash
git add docs/*.md scripts/__tests__/docs.test.ts scripts/__tests__/review-modes.test.ts
git commit -m "docs: five TL;DR-first pages, with a test that their links resolve"
```

---

### Task 3: The README, its tables, and the AGENTS.md line

**Files:**
- Modify: `README.md` (full rewrite)
- Delete: `.github/logo.svg`
- Modify: `AGENTS.md` (one bullet under "## Test-driven development, here")
- Modify: `scripts/__tests__/docs.test.ts`

**Interfaces:**
- Consumes: `read`, `outsideFences` from Task 2; the image paths from Task 1.
- Produces, in `docs.test.ts`: `firstCells(md: string, heading: string): string[]` — for the
  first table after the line that equals `heading`, the first cell of every body row with its
  backticks removed.

- [ ] **Step 1: Write the failing tests**

```ts
describe("the README", () => {
  const readme = read("README.md");
  const files = (dir: string) =>
    readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort();

  it("is at most 150 lines", () => {
    expect(readme.trimEnd().split("\n").length).toBeLessThanOrEqual(150);
  });
  it("lists the commands a person types, then the ones the chain runs", () => {
    expect(firstCells(readme, "### You type these")).toEqual(
      ["brainstorming", "grill-me", "implement-stack", "merge-stack", "init", "diff",
       "customize", "help", "cleanup"].map((c) => `/hitl:${c}`));
    expect(firstCells(readme, "### The chain runs these for you")).toEqual(
      ["review-spec", "review-plan", "handover", "review-slice", "umbrella-pr"].map((c) => `/hitl:${c}`));
  });
  it("lists every command file and no other", () => {
    const listed = [...firstCells(readme, "### You type these"),
      ...firstCells(readme, "### The chain runs these for you")];
    expect(listed.sort()).toEqual(files("commands").map((c) => `/hitl:${c}`).sort());
  });
  it("lists every agent file and no other", () => {
    expect(firstCells(readme, "## Agents").sort()).toEqual(files("agents"));
  });
  it("reads first cells only: a name in prose is not a listing", () => {
    const md = "help and evidence in prose\n\n## Agents\n\n| Agent | Does |\n|---|---|\n| `fixer` | x |\n";
    expect(firstCells(md, "## Agents")).toEqual(["fixer"]);
  });
  it("gives both drawings alt text", () => {
    for (const src of [".github/art/logo.svg", ".github/art/how-it-works.svg"]) {
      const tag = readme.match(new RegExp(`<img[^>]*src="${src}"[^>]*>`))?.[0];
      expect(tag).toMatch(/alt="[^"]{20,}"/);
    }
    const acts = readme.match(/<img[^>]*src="\.github\/art\/how-it-works\.svg"[^>]*>/)?.[0] ?? "";
    for (const act of ["interview", "findings", "verdict", "build"])
      expect(acts.toLowerCase()).toContain(act);
  });
});
```

- [ ] **Step 2: Run and see them fail**

Run: `pnpm test -- docs.test.ts`
Expected: "is at most 150 lines" fails (345); the table tests fail (`firstCells` undefined);
"gives both drawings alt text" fails (today's README shows `.github/logo.svg`).

- [ ] **Step 3: Write `firstCells` in `docs.test.ts`**

- [ ] **Step 4: Rewrite `README.md`**

Follow the spec's "README.md" outline exactly. Headings, in order, exactly these:
`# hitl`, `## Quick start`, `## Commands` (with `### You type these` and
`### The chain runs these for you`), `## Agents`, `## How it works`,
`## Staying up to date`, `## Docs`, `## License`. Fixed details:

- Both images are HTML `<img>` tags inside `<p align="center">`. Logo: `width="360"`.
  Four-act drawing: `width="100%"`. Alt texts: say what each drawing shows; the four-act one
  names the four acts and what happens in each, in one or two sentences per act.
- The quick-start `bash` block is the spec's, character for character.
- One row per command and agent, the description one line; take each from the `description:`
  line of its file in `commands/` or `agents/`, cut to what a newcomer needs.
- "Staying up to date": releases are automatic; `/plugin` → Marketplaces → `hitl` → enable
  auto-update; by hand `claude plugin marketplace update hitl` then
  `claude plugin update hitl`; link to `docs/updating.md`.
- No "Why", no "ideas", no evidence examples: those live in the docs pages now.

Then `git rm -q .github/logo.svg`.

- [ ] **Step 5: Add the line to `AGENTS.md`**

Under "## Test-driven development, here", after the "Prompts (agents, commands)…" bullet:

```markdown
- The drawings under `.github/art/` are written by the scripts beside them. How a drawing
  looks is validated by a human looking at it, like a prompt by a dry run; that each script
  reproduces its committed SVG is tested.
```

- [ ] **Step 6: Run the gates**

Run: `pnpm test` — Expected: every test green, including `plugin-prompts.test.ts` and
`review-modes.test.ts`.
Run: `pnpm format:check` — Expected: all files formatted.
Run: `wc -l README.md` — Expected: 150 or fewer; aim for about 120.
Run: `grep -rn "logo-drafts\|\.github/logo\.svg" --include='*.md' --include='*.ts' --include='*.mjs' --include='*.json' . --exclude-dir=node_modules --exclude-dir=docs/superpowers`
— Expected: no output.

- [ ] **Step 7: Commit**

```bash
git add README.md AGENTS.md scripts/__tests__/docs.test.ts
git commit -m "docs(readme): a one-minute README that maps to the docs pages"
```
