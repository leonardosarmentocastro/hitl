# README rework — design

**Review mode:** simple
**Ticket:** none
**Reviewed:** round 1 (2026-12-01) · round 2 (2026-12-01).

## Intent

A newcomer who lands on this repository should know, in about a minute of scanning, what hitl
is, how to start using it, which command to type, and how to stay current. Today's README is
345 lines of prose; people are tired of reading generated text and do not finish it.

The README becomes a short map. Depth moves into small `docs/*.md` pages that each open with a
TL;DR. Two animated drawings carry what prose carried before: a logo, and the chain of events
in four acts. A documentation website is a later feature, not this one.

## Goals

- README of about 120 lines (hard ceiling 150), readable top to bottom in about a minute.
- A quick start that leads with the plugin and `/hitl:brainstorming` — the fastest way to use
  hitl, with no install into the repository.
- One list of every command and agent hitl ships.
- One short section on staying up to date.
- Every fact in today's README survives: in the new README, in a docs page, or dropped on
  purpose with a reason.

## Non-goals

- A documentation website.
- Any change to commands, agents, templates, the doctrine or the scripts under `scripts/`,
  `installer/` and `runtime/`. Tests under `scripts/__tests__/` are in scope: one is added and
  one is repointed (see Constraints).
- A simplified still of the logo for favicon or social-card sizes.

## Anti-goals

- A README that needs scrolling past explanation to reach the install commands.
- Docs pages that repeat each other or the doctrine. A page links to `.hitl/HITL.md` or
  `doctrine/HITL.md` for a rule; it does not restate it.
- Calling hitl's commands "skills". hitl ships commands and agents and no skills.
- A real company's logo or trademark in a drawing. "AI" is a generic four-point sparkle.

## Constraints

- The branch is `docs/readme-rework`: a `docs/` branch causes no release. The pull request
  into `main` must keep that prefix.
- Markdown is never formatted (`.prettierignore`). The scripts under `.github/art/` are
  `.mjs` and must pass `pnpm format:check`.
- Two existing tests read `README.md`. `scripts/__tests__/plugin-prompts.test.ts` must stay
  green as it is. `scripts/__tests__/review-modes.test.ts` asserts that the README contains
  `three modes`, `**complete**` and `elaborate`; the modes move to `docs/how-it-works.md`, so
  those three README assertions are repointed at that page, which must contain those words.
- New pages live in `docs/` directly. `docs/superpowers/` is the only folder the wipe deletes.
- The drawings are plain SVG with CSS animation and no script, because GitHub shows a README
  image through `<img>`. They carry their own paper-coloured background, so they look the same
  in light and dark theme.

## Approaches

**Which path the quick start leads with.** Considered: `/hitl:init` first; both paths side by
side; `/hitl:brainstorming` first. *Chosen by the human:* the plugin and `/hitl:brainstorming`
first; `/hitl:init` is "a more elaborate version" and gets its own page.

**How the chain is explained in the README.** Considered: a static numbered list; a plain
animated box diagram; an animated cartoon in the logo's style. *Chosen by the human:* the
cartoon, in four stacked acts, after five drafts.

**How the drawings live in the repository.** Considered: only the SVG files; SVG files plus
the scripts that draw them, checked by eye; the scripts under `scripts/` with tests. *Chosen
by the human:* SVG files plus scripts in `.github/art/`, checked by eye — a test cannot tell
whether a drawing looks right.

## Design

### README.md

In this order, nothing else:

1. **Logo**, centred: `.github/art/logo.svg`, with alt text that says what the drawing
   shows.
2. **Title and tagline.** `# hitl`, then the existing line "Let coding agents do the typing.
   Keep the decisions." and one sentence saying what hitl is.
3. **Three bullets** on what it does: cold reviews at every stage; small stacked PRs built
   test-first; a human who decides only the design questions.
4. **Quick start.** Prerequisites in one short paragraph: Claude Code, Node 20+, git; on
   GitHub, `gh` installed and signed in; on GitLab, a `GITLAB_TOKEN` with the `api` scope, and
   `GITLAB_URL` set to the instance's address for a self-hosted GitLab. Then one fenced block:

   ```bash
   claude plugin marketplace add obra/superpowers-marketplace
   claude plugin install superpowers@superpowers-marketplace

   claude plugin marketplace add leonardosarmentocastro/hitl
   claude plugin install hitl@hitl
   ```

   Then: in any repository, `/hitl:brainstorming <what you want to build>`. One line each for:
   Matt Pocock's skills as an optional extra that `/hitl:grill-me` needs
   (`npx skills add mattpocock/skills`); and `/hitl:init` for a repository that should own the
   workflow, linking to `docs/install-into-repo.md`.
5. **Commands**, two tables, one row per command with one line of what it does:
   - *You type these* (9): `brainstorming`, `grill-me`, `implement-stack`, `merge-stack`,
     `init`, `diff`, `customize`, `help`, `cleanup`.
   - *The chain runs these for you* (5): `review-spec`, `review-plan`, `handover`,
     `review-slice`, `umbrella-pr`. One sentence says they can also be typed by hand.

   One sentence under the two command tables says an installed repository gets six commands
   without the `hitl:` prefix: these five and `implement-stack`.

   Then **Agents**, one table, nine rows: `spec-reviewer`, `plan-reviewer`, `slice-reviewer`,
   `adversarial-reviewer`, `security-reviewer`, `implementer`, `fixer`, `evidence`, `handover`.

   In all three tables the first cell of a row is the name in backticks and nothing else:
   `/hitl:<name>` for a command, `<name>` for an agent. The docs test reads those cells.
6. **How it works.** The four-act drawing, `.github/art/how-it-works.svg`, then one line
   linking to `docs/how-it-works.md`. Its alt text tells the four acts in words: it is all a
   screen reader, or a reader whose image failed to load, gets.
7. **Staying up to date.** Three lines at most: releases are automatic; how to turn on
   auto-update; the manual commands. Links to `docs/updating.md`.
8. **Docs.** A list of the five pages, one line each.
9. **License.**

### docs pages

Each page opens with `## TL;DR` of at most five one-line bullets, then the detail under short
headings. Sentences are short and concrete; no page explains why documentation matters.

| Page | Holds | Comes from today's README section |
|---|---|---|
| `docs/how-it-works.md` | The chain step by step; the three review modes; who decides what; the with/without comparison; the five ideas behind it | Why hitl · How it works · Where you decide · Your first feature · The ideas behind it |
| `docs/install-into-repo.md` | `/hitl:init` and `--adopt`; the table of files that land; how plugin mode differs (memory on the machine, the wipe PR, `/hitl:cleanup`, `/hitl:merge-stack`) | Install (the `/hitl:init` part) · What lands in your repository · Use it without installing |
| `docs/evidence.md` | Proof obligations, kinds, the two example kinds and obligations, the "not yet observed" notes | Evidence in the pull request, with the `## Evidence kinds` and `## Proof obligations` headings of its two examples |
| `docs/updating.md` | Auto-update, manual update, `/hitl:diff`, `/hitl:customize`, `/hitl:help` | Make it yours, keep it current |
| `docs/developing.md` | Local gates, the drift rule, where the drawings come from, a pointer to `AGENTS.md` for the manifest and releases | Developing |

"Every fact survives" is checked at the grain of a heading: each `##` and `###` of today's
README has a named new home or a named drop. Sentence-level wording is the builder's.

The preface, the install commands and the license stay in the README. The closing "Pairs well
with Matt Pocock's skills" paragraph is dropped: the quick start now says it.

### The drawings

Both drafts exist on the branch under `.github/logo-drafts/` and are the accepted look. The
work is to move them, not to redesign them, with one addition: the reduced-motion still
below.

- `.github/art/logo.svg` — from `b-cuphead.svg`. A robot sits on a hamster wheel and dangles a
  golden sparkle in front of a running human: the problem hitl answers. Eight drawings at
  twelve a second, 1930s cartoon style. It replaces `.github/logo.svg`, which is deleted.
- `.github/art/how-it-works.svg` — from `how-it-works.svg`. A 40-second loop in four stacked
  acts; the acts not playing are dimmed:
  1. *The interview* — the agent asks, the human answers, notes are taken; a second agent
     types the notes into the spec.
  2. *The review* — the human picks how hard the spec is reviewed: simple (one cold read),
     elaborate (plus one who tries to break it), complete (plus a security audit). The
     reviewers fill a findings table, each row with a severity.
  3. *The verdict* — the agent sorts findings into apply, decline and your call; asks the
     human about the last; amends the spec, up to two rounds; the human approves; the plans
     become small numbered slices, reviewed the same way; the handover letter is written.
  4. *The build* — in a new session, the letter reaches an agent's desk, which starts the
     wheel. Each slice does one lap past implementer, reviewer, fixer and evidence and becomes
     one PR. An umbrella opens over the pile and the human, seated, reviews it.
- `.github/art/logo.mjs` and `.github/art/how-it-works.mjs` — the scripts that write those two
  files, from `gen-b-cuphead.mjs` and `gen-how-it-works.mjs`. Running a script with no
  argument rewrites its SVG next to it. Each script's output is the same on every run (its
  random numbers are seeded).
- **Reduced motion.** When the reader's system asks for less movement
  (`prefers-reduced-motion: reduce`), both drawings hold still. The logo shows its first
  drawing. The four-act drawing shows all four acts undimmed, each at its end state: the spec
  written; the "complete" lane lit and the findings table full; the findings sorted, the spec
  stamped, the three slices stacked and the handover letter present; the lever pulled, three
  PRs on the desk under the umbrella, the human seated and the last stamp down. No film
  flicker in either.
- `.github/logo-drafts/` is deleted, including the earlier `b-rubberhose-v2` draft.

`AGENTS.md`, under "Test-driven development, here", gains one line: how the drawings under
`.github/art/` look is validated by a human looking at them, like prompts are validated by a
dry run; that each script reproduces its committed SVG is tested.

### One test file

`scripts/__tests__/docs.test.ts`, written first, proves four things that would otherwise rot:

- every relative link in `README.md` and `docs/*.md` — Markdown links and the `src` of HTML
  `<img>` tags alike — points at a file that exists, and every `#anchor` in such a link
  matches a heading of its target;
- the names in the first cells of the README's two command tables, taken together, equal the
  files in `commands/`, and the names in the first cells of its Agents table equal the files
  in `agents/` — nothing missing, nothing extra;
- `logo.mjs` and `how-it-works.mjs`, each run with a temporary directory as its output,
  write a file byte-for-byte equal to their committed SVG, and each committed SVG contains a
  `prefers-reduced-motion` rule. The scripts therefore take an optional output directory, used
  only by this test;
- `README.md` is at most 150 lines, and every `docs/*.md` has `## TL;DR` as its first `##`
  heading with at most five bullets under it.

## My calls

Decided by the agent, not by the human; each can be overturned at approval.

- **Where the review-modes assertions point.** They follow the modes to
  `docs/how-it-works.md` instead of keeping a modes line in the README; the four-act drawing
  already names the three modes there.
- **One slice, not two.** The art alone has nothing a test can prove, so splitting it off
  would cut below the thinness floor. About 14 files in all.
- **The link and command-list cases of the docs test.** They were not discussed; they are the
  cheapest way to keep the links and the command list true after this feature.
- **Where "use it without installing" went.** Its details moved to
  `docs/install-into-repo.md` as the comparison between the two ways of running hitl, instead
  of a sixth page.
- **The shared drawing code** (characters, film grain) may be pulled into
  `.github/art/lib.mjs` or left duplicated in the two scripts; the builder chooses.

## Decisions and declined alternatives

- **The drawing scripts are tested for reproduction only** (human, spec review round 1): the
  scripts are deterministic, so a test compares their output with the committed SVG; how a
  drawing looks stays validated by eye.
- **Reduced motion is respected** (human, spec review round 1), with the stills named under
  "The drawings".
- **O1 uses headless Chrome and `curl`, not a browser tool** (spec review round 2): a proof
  obligation's tools are matched by exact name, and no browser tool is certain to be in the
  implementation session.
- **Georgia is not embedded** (spec review round 2, accepted): an SVG shown through `<img>`
  cannot load a font, so the drawings' lettering falls back to the reader's serif face where
  Georgia is missing, and widths shift slightly.
- *Forwarded to the plan gate:* in the docs test, a link to a directory counts as resolved
  when the directory exists, and headings inside fenced code blocks are not anchors.
- *Forwarded to the plan gate:* the draft scripts fail `pnpm format:check` today, require an
  output-directory argument and write extra preview files; the plan must turn them into the
  scripts this spec describes, not only move them.

## Delivery slices

One slice.

| Slice | Owns |
|---|---|
| 1 — `readme-docs` | The new README, the five docs pages, the two drawings with their scripts, the `AGENTS.md` line and the docs test |

## Left to the builder

- The exact wording of every line, within the outline and the line budget.
- Display widths of the two images in the README.
- Fixing the three known rough spots of the how-it-works draft if cheap: the seated human's
  shoes show under the desk; the plan review is a caption only; the agent does not touch the
  lever. None blocks the slice.

## Proof obligations

### O1 — The README and both drawings render on GitHub

- **Claim:** On github.com, the branch's README shows the logo and the four-act drawing, in
  light and in dark theme, with no broken image.
- **Reference:** `https://github.com/leonardosarmentocastro/hitl/blob/<slice branch>/README.md`
  after the slice branch is pushed.
- **Method:** With `BASE=https://github.com/leonardosarmentocastro/hitl`: fetch
  `$BASE/raw/<slice branch>/.github/art/logo.svg` and
  `$BASE/raw/<slice branch>/.github/art/how-it-works.svg` with `curl -sL -o <file> -w
  '%{http_code} %{content_type}'`, one row each. Then screenshot the Reference with
  `google-chrome --headless=new --window-size=1280,3000 --screenshot=<file> <Reference>`,
  once as is (light) and once with `--force-dark-mode` added. Then screenshot each of the two
  raw URLs alone with `--force-prefers-reduced-motion` added.
- **Pass rule:** A row passes when the status is 200 and the content type starts with
  `image/svg+xml`. Two rows. Whether the page shows the drawings in both themes, whether they
  move, and whether the two reduced-motion stills match the description under "The drawings"
  are not measured: the human looks at the four screenshots and opens the Reference once.
- **Artefact:** The two-row table, the light and dark page screenshots, the two
  reduced-motion screenshots, and the Reference as a link.
- **Tools:** command: google-chrome, command: curl

### O2 — The quick start installs both plugins on a machine that has neither

- **Claim:** The commands in the README's quick start, run as written, leave superpowers and
  hitl installed. They install the published plugins, not this branch: the obligation proves
  the block still works after being moved, not anything the slice changed in the plugin.
- **Reference:** The fenced `bash` block under `## Quick start` in `README.md` on the slice
  branch, copied character for character.
- **Method:** Create an empty directory and export it as `CLAUDE_CONFIG_DIR`. Run each line of
  the Reference in order, recording its exit code. Then run `claude plugin list` in the same
  environment.
- **Pass rule:** One row per command, passing when its exit code is 0. One row for
  `claude plugin list`, passing when its output names both `superpowers` and `hitl`. Starting
  `/hitl:brainstorming` is not measured: a fresh configuration directory is not signed in.
- **Artefact:** The table, and the full terminal output as a text file.
- **Tools:** command: claude

### O3 — No link in the README or the docs pages is broken

- **Claim:** Every relative link and anchor in `README.md` and `docs/*.md` resolves.
- **Reference:** The files on the slice branch.
- **Method:** Run `pnpm test -- docs.test.ts`. Separately list every relative link the test
  visited, one row per link: source file, target, resolved or not.
- **Pass rule:** The command exits 0 and no row is unresolved.
- **Artefact:** The table and the command's result line.
- **Tools:** command: pnpm

### O4 — Nothing in today's README was lost by accident

- **Claim:** Every section of the README on `main` is, on the slice branch, either present in
  the new README, moved to a named docs page, or listed in this spec as dropped.
- **Reference:** `git show origin/main:README.md`, and the table under "docs pages" in this
  spec.
- **Method:** List every `##` and `###` heading of the Reference README. For each, find where
  its content is on the slice branch (file and heading) by reading both; one row per heading:
  old heading, new place, or "dropped" with the reason this spec gives.
- **Pass rule:** A row passes when it names a place that exists and holds that content, or a
  drop this spec names. A row with neither fails.
- **Artefact:** The table.
- **Tools:** command: git

### O5 — The README lists every command and agent, and only those

- **Claim:** The command and agent names in `README.md` equal the files in `commands/` and
  `agents/`.
- **Reference:** `ls commands agents` on the slice branch: 14 commands, 9 agents.
- **Method:** Run `pnpm test -- docs.test.ts`. Separately write, side by side with their
  counts, the names in the first cells of the README's two command tables against the files
  in `commands/`, and those of its Agents table against the files in `agents/`.
- **Pass rule:** The command exits 0 and the two lists are equal.
- **Artefact:** The two lists with counts, and the command's result line.
- **Tools:** command: pnpm
