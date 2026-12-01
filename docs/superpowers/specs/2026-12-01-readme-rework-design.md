# README rework — design

**Review mode:** simple
**Ticket:** none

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
  `installer/` and `runtime/`.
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
- `scripts/__tests__/plugin-prompts.test.ts` reads `README.md`; it must stay green.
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

1. **Logo**, centred: `.github/art/logo.svg`.
2. **Title and tagline.** `# hitl`, then the existing line "Let coding agents do the typing.
   Keep the decisions." and one sentence saying what hitl is.
3. **Three bullets** on what it does: cold reviews at every stage; small stacked PRs built
   test-first; a human who decides only the design questions.
4. **Quick start.** Prerequisites in one line (Claude Code, Node 20+, git; `gh` signed in on
   GitHub, or `GITLAB_TOKEN` on GitLab). Then one fenced block:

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

   Then **Agents**, one table, nine rows: `spec-reviewer`, `plan-reviewer`, `slice-reviewer`,
   `adversarial-reviewer`, `security-reviewer`, `implementer`, `fixer`, `evidence`, `handover`.
   One sentence says an installed repository gets the six chain commands without the `hitl:`
   prefix.
6. **How it works.** The four-act drawing, `.github/art/how-it-works.svg`, then one line
   linking to `docs/how-it-works.md`.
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
| `docs/evidence.md` | Proof obligations, kinds, the two example kinds and obligations, the "not yet observed" notes | Evidence in the pull request |
| `docs/updating.md` | Auto-update, manual update, `/hitl:diff`, `/hitl:customize`, `/hitl:help` | Make it yours, keep it current |
| `docs/developing.md` | Local gates, the drift rule, where the drawings come from, a pointer to `AGENTS.md` for the manifest and releases | Developing |

The preface, the install commands and the license stay in the README. The closing "Pairs well
with Matt Pocock's skills" paragraph is dropped: the quick start now says it.

### The drawings

Both drafts exist on the branch under `.github/logo-drafts/` and are the accepted look. The
work is to move them, not to redesign them.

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
- `.github/logo-drafts/` is deleted, including the earlier `b-rubberhose-v2` draft.

`AGENTS.md`, under "Test-driven development, here", gains one line: the drawings under
`.github/art/` are validated by a human looking at them, like prompts are validated by a dry
run, and their scripts are not unit-tested.

### One test

`scripts/__tests__/docs.test.ts`, written first, proves two things that would otherwise rot:

- every relative link in `README.md` and `docs/*.md` points at a file that exists, and every
  `#anchor` in such a link matches a heading of its target;
- every file in `commands/` and `agents/` is named in `README.md`, and the README names no
  command or agent that has no file.

## My calls

Decided by the agent, not by the human; each can be overturned at approval.

- **One slice, not two.** The art alone has nothing a test can prove, so splitting it off
  would cut below the thinness floor. About 14 files in all.
- **The docs test above.** It was not discussed; it is the cheapest way to keep the links and
  the command list true after this feature.
- **Reduced motion.** Both drawings stop on one still drawing when the reader's system asks
  for reduced motion (`prefers-reduced-motion`). A looping animation at the top of a page is a
  real distraction for some readers.
- **Where "use it without installing" went.** Its details moved to
  `docs/install-into-repo.md` as the comparison between the two ways of running hitl, instead
  of a sixth page.
- **The shared drawing code** (characters, film grain) may be pulled into
  `.github/art/lib.mjs` or left duplicated in the two scripts; the builder chooses.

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
- **Method:** Open the Reference in a browser with `prefers-color-scheme` light, wait for the
  images, take a full-page screenshot; repeat with dark. For each screenshot, record one row
  per drawing: whether its `<img>` loaded (natural width greater than zero).
- **Pass rule:** A row passes when the image loaded. Four rows: two drawings, two themes.
  Motion is not measured: the human watches the Reference once.
- **Artefact:** The two screenshots, the four-row table, and the Reference as a link.
- **Tools:** tool: a browser the session can drive (Claude in Chrome or Playwright)

### O2 — The quick start installs both plugins on a machine that has neither

- **Claim:** The commands in the README's quick start, run as written, leave superpowers and
  hitl installed.
- **Reference:** The fenced `bash` block under `## Quick start` in `README.md` on the slice
  branch, copied character for character.
- **Method:** Create an empty directory and export it as `CLAUDE_CONFIG_DIR`. Run each line of
  the Reference in order, recording its exit code. Then run `claude plugin list` in the same
  environment.
- **Pass rule:** One row per command, passing when its exit code is 0. One row for
  `claude plugin list`, passing when its output names both `superpowers` and `hitl`. Starting
  `/hitl:brainstorming` is not measured: a fresh configuration directory is not signed in.
- **Artefact:** The table, and the full terminal output as a text file.
- **Tools:** command: claude, command: git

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
- **Method:** Run `pnpm test -- docs.test.ts`. Separately write both lists side by side with
  their counts.
- **Pass rule:** The command exits 0 and the two lists are equal.
- **Artefact:** The two lists with counts, and the command's result line.
- **Tools:** command: pnpm
