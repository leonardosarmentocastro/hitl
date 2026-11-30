# Proof obligations — design

**Status:** awaiting review.
**Review mode:** complete
**Ticket:** none

## Goal

Let a feature's spec state what must be *shown*, not only what must be built, and have the
workflow show it in the pull request — so the human reads the evidence instead of opening the
application and checking by hand.

Two cases drive it:

- **A screen that must match its design.** Today the human asks for before/after screenshots
  and a table of every element's expected value (from Figma) against its measured value, and
  checks the PR against them. The implementer should loop until the table is clean, and the PR
  should carry the table.
- **A plugin whose skills must work end to end.** Today nobody has time to run every skill and
  scenario by hand. An agent should run each scenario and the PR should show what it observed.

The idea comes from formal verification, taken as far as it is affordable here: a proof is a
checked claim against a stated specification, so the work is in stating the claim precisely
before the code exists; it is worth doing for a few chosen claims, not for everything; and a
stated objective is hackable, so whoever writes the code is not the one whose measurement the
human reads.

## Terms

- **Proof obligation** — one thing the human would otherwise check by hand, written in the
  spec so that an agent can check it and show the result.
- **Evidence** — what an obligation's check produced: screenshots, tables, run output.
- **Kind** — a reusable recipe for obligations a repository asks for often (`figma-match`),
  written once per repository.
- **Row** — one line of an obligation's result: one compared element, one scenario.

## Behaviour

### 1. An obligation has five parts

```
### O1 — The Settings screen matches its design

- **Kind:** figma-match            (optional — fills the parts the kind defines)
- **Claim:** what must be true.
- **Reference:** what it is compared against (a design frame URL, an expected end state).
- **Method:** how it is measured, step by step.
- **Pass rule:** when a row counts as passing.
- **Artefact:** what the PR must show.
- **Tools:** what the method needs    (only when no kind supplies it)
```

- Obligations live in a `## Proof obligations` section of the feature's spec. Each has an id,
  `O<N>`, a positive integer without leading zeros, unique across every spec on the feature
  branch (a branch that gains a second spec continues the numbering).
- An obligation that names a kind takes its Method, Pass rule, Artefact and Tools from the
  kind; a part written in the obligation replaces the kind's. Claim and Reference are always
  written in the obligation.
- An obligation is valid only if an agent that was not in the design conversation could carry
  it out without asking anything.
- A feature with nothing to show beyond its tests says so: the section's body is the line
  `None beyond the tests.` followed by one sentence saying why. The section is never absent
  and never empty.
- Ordinary unit and integration tests are not obligations. They stay under the test-driven
  rule and the local gates. A test written as code that the human wants to *see* run (an
  end-to-end suite) is an obligation whose method is "run this command" and whose artefact is
  its result.

### 2. Kinds belong to the repository

hitl ships the five-part shape and no kinds.

- **Installed repositories** keep kinds in `AGENTS.md`, under `## Evidence kinds`, one
  `### <kind-name>` (kebab-case) per kind.
- **Repositories without an install** keep each kind as a project-memory fact of a new type,
  `evidence-kind`, named after the kind. It reaches every command through the hitl context
  block like any other fact.

A kind states **Method**, **Pass rule**, **Artefact**, **Tools** and, optionally,
**Applies when** — the standing default ("any change to a screen") — one
`- **<Part>:** <text>` bullet each, the same form as an obligation's parts. Tools is a
comma-separated list of entries of two forms: `command: <name>` (a program that must be on
the PATH) and `tool: <name>` (a tool the Claude session must have, such as one a connector
provides).

The two driving cases are written up in the README as worked examples of a kind, not shipped
as kinds.

### 3. The evidence pass

The design conversation gains one phase. After the approach is chosen and before the spec is
written, `/hitl:brainstorming` and `/hitl:grill-me` run the evidence pass, one question at a
time:

1. What would you check by hand before merging this?
2. For each answer: compared against what?
3. Which of this repository's kinds apply? (Every kind whose *Applies when* fits the feature
   is proposed; the human keeps or drops each.)
4. What must you see in the PR to stop checking by hand?

The pass ends with the obligations played back to the human, then written into the spec. In a
grill, the pass belongs to the grill's hand-over: the brainstorm runs it.

### 4. The spec gate checks the obligations

There is no new gate and no new document. `/review-spec` reviews the section with the rest of
the spec. The spec reviewer (and, in the heavier modes, the adversarial reviewer) reports:

- **MISSING** — no `## Proof obligations` section, or an empty one; an obligation without one
  of its parts; a kind the repository does not define.
- **UNCLEAR** — an obligation an agent outside the conversation could not carry out without
  asking.
- **UNPROVEN** — a pass rule that would pass without the claim being true.

A script reads the section so that nothing downstream depends on an agent's reading of it:
`evidence list <specs>` prints each obligation's id and kind, prints `none` for the "none
beyond the tests" form, and refuses a malformed section (duplicate id across the specs, id
out of form, a part missing, a kind the repository does not define). A spec with no section
at all is refused while it has no `**Reviewed:**` line, and read as `none` once it has one —
a spec reviewed before this feature existed, or one whose MISSING finding the human
declined. Either way the human has seen it.

### 5. Each slice plan says what it proves

A slice plan's header block gains `**Proves:**` — the ids that slice demonstrates, comma
separated, or `none`.

- Every obligation of the spec is proved by exactly one slice: the slice after which its claim
  is true.
- `evidence check <specs> <plans>` refuses an obligation no plan proves, one two plans prove,
  an id the spec does not have, and a plan without the line. `/review-plan` runs it before the
  reviewer, and the plan reviewer reports the same as MISSING or CONFLICTS.
- When the spec says `None beyond the tests.`, every plan says `**Proves:** none`.
- When every spec reads as `none`, a plan without the line is read as `**Proves:** none`, so a
  stack already in progress when this feature is installed runs on unchanged.
- The stack table does not change. Whoever needs a slice's obligations reads the plan.

### 6. Tools are checked before the first slice

Before the first slice starts — and at the start of a fix-up run — `/implement-stack` runs
`evidence tools <specs> <plans of the remaining slices>`. The script resolves each
obligation's kind (from `AGENTS.md` in an installed repository, from the project-memory
facts otherwise), applies the obligation's own parts over the kind's, checks every
`command:` entry on the PATH, and prints every `tool:` entry. The orchestrator checks those
against the tools the session has. A missing tool, or a kind that is not defined, is a STOP
that names it. No slice starts.

### 7. The implementer works toward the obligations

The implementer's brief names the obligations its slice proves. It may measure as often as it
needs to converge. Its measurements are scratch: they are never committed and never reach the
PR. When it cannot satisfy something, its report names the obligation, what it could not
satisfy, and what blocks it ("the title sits inside a design-system component this repository
cannot upgrade").

**Open — the human decides:** whether the implementer and the fixer get every tool the session
has, as the evidence agent does, so that they can measure with a browser or a design tool
(see § Open question).

### 8. The `evidence` agent measures the final code

A new agent, `evidence`, runs last in every slice whose plan proves at least one obligation:
implementer → review → fixer (→ second review → second fixer in the heavier modes) →
**evidence** → PR. A slice that proves `none` skips it.

- It is not shown the implementer's reasoning or measurements. Its brief holds the spec, the
  plan, the obligations to prove, their kinds, the slice branch and its parent.
- It follows each obligation's Method and writes only under
  `docs/superpowers/evidence/<feature>/slice-<N>/`: the artefact files, a `results.json`
  (per obligation: id, claim, and one entry per row with its label, expected, measured,
  status — `pass`, `fail` or `not-measured` — and an empty `reason`), and an `evidence.md`
  holding the section for the PR.
- When an earlier `results.json` exists for the slice (its own earlier run, never the
  implementer's), it reuses those row labels for the same elements, so a reason stays attached
  to its row.
- A row it could not measure is `not-measured`, with why in its measured value. Nothing is
  invented.
- It has no fixed tool list, so it can use whatever the session has (a browser, a design
  tool). In exchange, the orchestrator verifies afterwards that the working tree changed only
  under the evidence folder. Anything else changed is a STOP: that is a broken rule, not a
  failing row.
- A method that needs the state before the slice (a "before" screenshot) takes it from the
  slice's parent in a throwaway checkout outside the working tree.

### 9. Failing rows

If any row fails, there is **one repair pass**. The fixer is given every failing row by its
label, with what the implementer reported as blocked and any reason an earlier run recorded,
as hints. For each row it either fixes it or states what blocks it, keyed by the row's label.
The gates run; the evidence agent then measures the whole slice again, from scratch. The
orchestrator writes the fixer's reasons into the new `results.json`, onto the rows that still
fail. There is never a second repair pass. The repair's commits are not reviewed again, as
with a second fixer today.

`not-measured` rows do not go to the repair — they are a missing tool or access, not a code
fault — and do not count as passing.

Evidence never stops the stack. A row still failing after the repair is shown in the PR with
its reason, or as `no reason given after one repair`.

### 10. What the slice PR shows

The evidence files are committed on the slice branch (`docs(evidence): slice <N>`) and pushed.
The PR body gains `## Evidence`, above the fold, after `## Needs you`:

```
## Needs you

- O1 · Page title font size: expected 24px, measured 20px — inside a design-system component this repository cannot upgrade.

<!-- evidence -->
## Evidence

### O1 — The Settings screen matches its design · 11 of 12 rows pass

| Before | After |
|---|---|
| <image> | <image> |

| Element | Expected | Measured | |
|---|---|---|---|
| Page title — font size | 24px | 20px | ✗ |
| Save button — height | 40px | 40px | ✓ |
…
<!-- /evidence -->
```

- Images are linked at the exact commit that added them, so the link survives the branch and
  the wipe. The PR shim gains a command that prints that link for the repository's host.
- A table of up to 40 rows is shown whole. A longer one shows its failing rows and links to
  the full table at the same commit.
- `## Needs you` gains one allowed kind of line: one per failing or unmeasured row, with its
  reason. With more than five such rows in one obligation, the first five are listed and the
  rest counted, pointing at `## Evidence`.
- If a repair pass ran, the section's last line says so: `One repair pass ran after review.`
- Project-memory `pr-section` facts are unchanged and independent of this.

### 11. Fix-ups keep the evidence current

When a fix-up changes a slice's code, the evidence agent measures that slice again after the
fixers, with the same one repair pass. The new files are committed, and the PR body's text
between the `evidence` markers, and the evidence lines of `## Needs you`, are replaced. Nothing
else in the body is rewritten. The fix-up's comment says the evidence was measured again.

Slices restacked on top of a fixed-up slice are not measured again. Their links are pointed at
their new commits.

### 12. The umbrella PR summarises

The umbrella PR body gains `## Evidence`: one row per obligation — its claim, the slice PR that
proved it, rows passing out of total — and under it every row still failing, with its reason.
`evidence summary` builds it from the slices' `results.json` files, read from the feature
branch for merged slices and from each slice's branch otherwise; `/umbrella-pr` refreshes it
between markers whenever it refreshes the stack. When no `results.json` can be found (the
wipe has merged), the section is left exactly as it is. Nothing is measured again.

### 13. Evidence is transient

The evidence folder lives under `docs/superpowers/`, so the wipe PR removes it with the specs
and plans, and a repository without an install archives it with them. The PR bodies keep the
record. The wipe PR's description and the doctrine say "specs, plans, handover and evidence".

## Non-goals

- Renaming hitl or recasting the doctrine around evidence.
- A ladder of verification levels. Obligations are a list, not a rank.
- Kinds built into hitl, or any knowledge of Figma, browsers or Jira in hitl itself.
- A separate evidence document or a gate of its own.
- Measuring again on the finished feature branch.
- Restating unit and integration tests as obligations.
- Reviewing the repair pass's commits.
- A `/hitl:init` question that writes kinds; the human adds the first kind by hand or through
  the "Remember this for this project?" question.

## Anti-goals

- An implementer that can make its own evidence look clean: only the evidence agent's
  measurement reaches the PR.
- An obligation that a plausible check passes without the claim being true.
- A pipeline that stops halfway for a missing tool.
- A failing row hidden below the fold.

## Proof obligations

None beyond the tests. The agent and the PR section that would carry this feature's evidence
do not exist until its third slice; its prompts are checked by the fixture dry runs this
repository already requires.

## Approaches

How the evidence agent reaches its tools was the open choice.

1. **It uses whatever the session has (chosen).** No fixed tool list; each kind names its
   tools; they are checked before the first slice; the orchestrator verifies the agent changed
   only the evidence folder. Both driving cases work with the tools the human already uses.
2. **Shell commands only.** Tightly limited and repeatable, but every repository must script
   every kind before anything works, and "run this skill in a fresh session" fits badly.
3. **The main session measures.** Nothing to build for tool access, but the measurer is no
   longer independent of the implementation.

## Decisions and declined alternatives

- **Obligations in the spec, not in a document of their own.** A second document can disagree
  with the first, hides the claim from the spec reviewer, and costs one more approval on every
  feature. The evidence pass gives the question its own moment instead.
- **A list, not levels.** A design-match table is not "more" than an end-to-end run.
- **The implementer measures, but privately.** Without a target it cannot converge on a
  pixel-exact screen; a measurer-only design would cap that loop at two cycles.
- **A new agent, not the slice reviewer.** The reviewer runs before the fixer, so its
  measurements would describe code that then changes, and it is read-only.
- **One repair pass, then flag — never stop.** The human chose to revisit a stubborn row later
  over halting an unattended run.
- **Every failing row goes to the repair, not only unexplained ones.** Deciding which reported
  blocker belongs to which measured row is a judgement no script can make; giving the fixer
  every failing row by its label makes the reasons exact. It costs a fixer run on a slice whose
  failures were all already explained. (Changes the grill's "only rows nobody explained";
  proposed to the human, open to correction.)
- **Kinds are resolved by a script, not read by an agent**, so the tools check before the
  first slice cannot miss an entry.
- **Tools checked for the whole stack, once, up front.**
- **Evidence committed in the feature's documents folder.** No new storage; the host has no
  way to upload an image into a PR description.
- **`**Proves:**` in the plan, not left to the evidence agent to work out.** An agent deciding
  which obligations apply is the loose target this feature exists to remove.
- **The stack table is left alone.** Its columns are parsed by name.
- **Both install modes from the first slice that touches kinds.** The frontend case lives in a
  repository where hitl cannot be installed.

Calls made while writing this, open to correction:

- An obligation without a kind carries its own Tools line (a sixth, optional line).
- An evidence agent that changes anything outside the evidence folder is a STOP.
- The 40-row and five-line limits in the PR body.
- Restacked slices get new links, not new measurements.
- A spec reviewed before this feature, with no section, counts as `none`.

## Open question

Do the implementer and the fixer get every tool the session has?

- **Yes:** the implementer can measure and loop toward a design reference, the point of the
  design-match case. They could also reach connectors with side effects; their instructions
  forbid it and nothing enforces it. They can already run any shell command.
- **No:** no new access, but in the design-match case the implementer cannot measure, so it
  cannot converge, and every mismatch lands in the single repair pass, where the fixer cannot
  measure either.

Recommended: yes.

## Unknowns to settle in the first slice that opens a real PR with images

Whether an image linked at a commit renders inline in the PR of a private repository, on
GitHub and on GitLab. If it does not, the section shows the same link as a clickable line and
the rest of the design stands.

## Load-bearing lines this adds

Parsed by `evidence`, and refused by `/hitl:customize` like the existing ones: the
`## Proof obligations` heading and its `### O<N> —` headings; the `None beyond the tests.`
line; the `**Proves:**` header line of a slice plan; the `## Evidence kinds` heading of
`AGENTS.md`; the `evidence` markers in a PR body.

## Delivery slices

1. **Declare.** A spec can carry proof obligations and the spec gate checks them: the section
   and its five parts in the doctrine, kinds in both install modes (the `evidence-kind` fact
   type), the evidence pass in both entry commands, the reviewers' checks, `evidence list`,
   and a fixture spec with one sound and one unsound obligation.
2. **Assign.** Every obligation is proved by exactly one slice: `**Proves:**`,
   `evidence check`, `/review-plan` and the plan reviewer, fixture plans.
3. **Prove.** A slice PR shows its evidence: the tools check (`evidence tools`), the implementer's brief, the
   `evidence` agent, the repair pass, the commit and its links, `## Evidence` and the
   `## Needs you` lines, the wipe wording, and a fixture the agent can be run on whose
   obligation a shell command can measure, with one row planted to fail.
4. **Keep current.** Fix-ups measure again and replace the section; restacked slices get new
   links; the umbrella PR summarises (`evidence summary`); the README's two worked examples.

## Left to the builder

- The script's file layout and whether `evidence` is one script with four subcommands.
- The exact wording of the agent's prompt and of the reviewers' added checks.
- How the PR shim reads an existing body to replace the text between the markers.
- The link form per host.
- Where a throwaway checkout of the parent is created.
