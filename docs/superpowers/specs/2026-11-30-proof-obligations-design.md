# Proof obligations — design

**Status:** awaiting review.
**Review mode:** complete
**Ticket:** none
**Reviewed:** round 1 (2026-11-30) · round 2 (2026-11-30).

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
  `### <kind-name>` (kebab-case) per kind. They read only that; an `evidence-kind` fact in
  project memory is ignored there, as installed mode reads no project memory.
- **Repositories without an install** keep each kind as a project-memory fact of a new type,
  `evidence-kind`, named after the kind. It reaches every command through the hitl context
  block like any other fact. Those kinds live on one machine: a colleague running the same
  stack on another machine must have the same facts, or the kind is refused as undefined.
  That is the price of committing nothing hitl-owned to the repository.

A kind states **Method**, **Pass rule**, **Artefact**, **Tools** and, optionally,
**Applies when** — the standing default ("any change to a screen") — and **Touches** —
tracked paths the method's own tooling rewrites as a side effect (`next-env.d.ts`), which the
orchestrator restores after the run (§ 8) — one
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
grill, the pass belongs to the grill's hand-over: the brainstorm runs it, and the obligations
it adds are new, not a reopening of the grill's settled decisions. When the grill already
settled obligations, the pass plays them back and asks only what they leave open.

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
out of form, a part missing, a kind the repository does not define).

- `/review-spec` runs it on every round, before the reviewer. A refusal does not stop the
  review: it enters the triage table as a MISSING finding, one row per reason, and it can
  only be APPLY or YOUR CALL — never declined. Fixing it, or removing the malformed
  obligation, is the only way out, so no approved spec carries a section the script refuses.
  The human may answer that YOUR CALL in one of two ways: fix the obligation now, or replace
  the section with `None beyond the tests.` and one sentence saying why.
- A spec with no section at all is always refused, whatever its `**Reviewed:**` line says.
  A stack already in progress when this feature arrives stops at `/implement-stack` with the
  refusal, which names the two lines to add (the heading, and `None beyond the tests.` with a
  reason) in one commit by hand. That is a one-time edit, and it keeps a new spec from slipping
  through without the section.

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
  stack already in progress needs only the spec's one-time edit (§ 4).
- `**Proves:**` is not one of the plan edits the implementer is allowed to make.
- The stack table does not change. Whoever needs a slice's obligations reads the plan.
- An obligation is measured only in the slice that proves it. A later slice that changes the
  same screen does not measure it again: an accepted gap, the price of not re-measuring the
  finished branch.

### 6. Tools are checked before the first slice

Before the first slice starts — and at the start of a fix-up run — `/implement-stack` runs
`evidence tools <specs> <plans of the remaining slices>`. The script resolves each
obligation's kind (from `AGENTS.md` in an installed repository, from the project-memory
facts otherwise), applies the obligation's own parts over the kind's, checks every
`command:` entry on the PATH, and prints every `tool:` entry. The orchestrator checks each
printed `tool:` name against the names of the tools the session has, by exact string match —
a lookup, not a judgement; a `tool:` entry ending in `*` matches by prefix (a connector's
tools share one), and the script refuses a bare `*` or any entry with nothing before the `*`. A missing tool, or a kind that is not defined, is a STOP that names it. No
slice starts. Subagents without a fixed tool list get the session's tools; that is the
assumption this check rests on.

In a repository without an install the kinds live in project memory, outside any commit, so
no commit check (§ 8) can tell that one changed while the stack runs. There the same run of
the script resolves every remaining slice's objective once, and the orchestrator keeps it
for the whole run.

### 7. The implementer works toward the obligations

The implementer's brief names the obligations its slice proves. It may measure as often as it
needs to converge. Its measurements are scratch: they are never committed and never reach the
PR. When it cannot satisfy something, its report names the obligation, what it could not
satisfy, and what blocks it ("the title sits inside a design-system component this repository
cannot upgrade").

The implementer and the fixer lose their fixed tool lists, as the evidence agent does, so that
they can measure with a browser or a design tool. Their instructions forbid using a tool for
anything but building and measuring the slice — no writes through a connector — and nothing
enforces that beyond the instruction; they can already run any shell command.

### 8. The `evidence` agent measures the final code

A new agent, `evidence`, runs last in every slice whose plan proves at least one obligation:
implementer → review → fixer (→ second review → second fixer in the heavier modes) →
**evidence** → PR. A slice that proves `none` skips it.

- It is not shown the implementer's reasoning or measurements. Its brief holds the
  obligations to prove with their kinds resolved, the slice branch and its parent.
- **The objective is frozen.** The obligations and resolved kinds in the brief are
  `evidence tools`' output taken at the slice's start from the slice's parent, never read from
  the slice branch. In a fix-up it is taken from the slice's tip before the fix-up, not from
  its parent: a parent that gained plans or a spec since would stop a slice not yet rebased
  on it, falsely. Any commit by the implementer or a fixer that changes the spec's
  `## Proof obligations` section, `AGENTS.md`'s `## Evidence kinds` section or a plan's
  `**Proves:**` line is a STOP, checked with the evidence-folder check below. An author of the
  code cannot loosen what its code is measured against. Without an install the objective is
  instead the copy the tools check kept before the first slice (§ 6): each slice's evidence
  agent is given that copy, and kinds are not resolved again during the run, so a kind edited
  in project memory while the stack runs changes nothing.
- It follows each obligation's Method and writes only under
  `docs/superpowers/evidence/<feature>/slice-<N>/`: the artefact files, and a `results.json`
  (per obligation: id, heading, the artefact files with their captions, and one entry per
  row with its label, expected, measured, status — `pass`, `fail` or `not-measured` — and an
  empty `reason`). It writes no prose for the PR.
- **What the PR shows is rendered by a script, not written by the agent.**
  `evidence render` builds `## Evidence` and the evidence lines of `## Needs you` from
  `results.json` alone. It escapes table cells, refuses any label, value or reason that
  holds an `evidence` marker or a line starting with `#`, and refuses a `results.json` that
  does not validate. A ✓ in the PR therefore always means `pass` in the file.
- **Artefacts are published for good.** They are pushed, and linked at a commit, so they
  outlive the wipe in the history. The agent's instructions forbid capturing credentials,
  tokens or real personal data, and tell it to mark a row `not-measured` rather than commit a
  capture of an error page showing environment values. Before the commit, the orchestrator
  refuses the folder — a STOP — if it holds a symlink, or a text file containing any value
  longer than eight characters from the repository's ignored `.env*` files. Images cannot be
  scanned; the instruction and the human's own reading cover them.
- When an earlier `results.json` exists for the slice (its own earlier run, never the
  implementer's), it reuses those row labels for the same elements, so a reason stays attached
  to its row.
- A row it could not measure is `not-measured`, with why in its measured value. Nothing is
  invented.
- It has no fixed tool list, so it can use whatever the session has (a browser, a design
  tool). In exchange, the orchestrator records HEAD and the branch before the run and checks
  after it:
  - HEAD and the branch are unchanged, and the agent made no commit;
  - no tracked file changed outside the evidence folder, once the orchestrator has restored
    the paths the kinds declare under **Touches** (it restores them; the agent restores
    nothing, so a run that edited code and put it back would still be caught);
  - no untracked, non-ignored file appeared outside it;
  - `.claude/settings.local.json` and `.git/hooks/` are unchanged (compared by content).

  Any of these is a STOP: a broken rule, not a failing row. Other ignored files (build output,
  a dev-server cache) are not checked. Side effects outside the repository — a connector's
  writes, a comment on a PR — cannot be checked; only the agent's instructions forbid them,
  and the doctrine says so, naming the expected route: an instruction planted in a page or a
  design frame the agent reads.
- The agent stops every process it started (a dev server, a browser) before it finishes, so
  the next gate or slice does not meet a port in use.
- A method that needs the state before the slice (a "before" screenshot) takes it from the
  slice's parent in a throwaway checkout the orchestrator creates outside the working tree,
  in a private temporary directory. It is set up as a design worktree is (§ Feature branches:
  the ignored setup files, `.worktreeinclude` else `.env*`) plus the repository's install
  step. A failed setup makes the "before" rows `not-measured`, saying why. The orchestrator
  removes the checkout after the run, since it holds copies of those setup files.

**The folder belongs to the evidence agent alone.** The orchestrator owns its lifecycle:

- The orchestrator records the id of every `docs(evidence): slice <N>` commit it makes.
  Any other commit on the slice that touches `docs/superpowers/evidence/` — by the
  implementer, a fixer, or a fix-up's fixers — is a STOP. The check runs before each
  evidence run and after the fixers of every fix-up, whether or not a re-measure follows.
- Before each evidence run, the orchestrator moves the slice's folder out of the tree, into a
  private temporary directory, keeping only the previous `results.json` aside for its row
  labels, and gives the agent an empty folder. Stale artefacts of rows that no longer exist
  never survive a re-measure. The move is not committed: the branch never carries a commit
  that removes the folder, only the one that replaces its content after the measurement.
- Between the first measurement and the repair, and in a fix-up for the whole run of the
  fix-up's agents, the folder sits outside the tree, so no fixer can edit it; each of those
  agents is told the folder is absent on purpose and must not be staged or restored, and a
  commit of theirs that touches it is caught by the check above.

**An evidence run that produces nothing usable** — the agent fails, `results.json` is missing
or does not validate, an obligation the slice proves is absent, a row has no status — is
retried once, measuring every obligation again. If it fails again, the obligations it did not
deliver are shown as `not measured — the evidence run produced nothing usable`, with one
`## Needs you` line saying so; the ones it did deliver stand. The PR never opens with
evidence missing in silence.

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

If the gates are red after the repair fixer, the repair's commits are reverted (one revert
commit, so history shows it), the first measurement stands, and one `## Needs you` line says
the repair broke the gates and was undone. The fixer's per-row reasons are still written onto
the first measurement's failing rows. The doctrine's "a fixer that cannot reach green"
stop does not apply to the repair pass: it applies to fixers acting on review findings.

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
else in the body is rewritten. If that leaves `## Needs you` with no line, the section is
removed; if the body had none and evidence now needs one, it is created in its place after
`## Why`. The fix-up's comment opens with the new evidence `## Needs you` lines, as it does
for the other kinds, and says the evidence was measured again.

In a fix-up the frozen objective (§ 8) is taken from the slice's tip before the fix-up
(without an install: from the fix-up run's own tools check, § 6), and
the slice's evidence folder is moved out of the tree, uncommitted, before the fix-up's first
agent runs. A fix-up that changed no code moves it back and commits nothing; one that
changed code ends with one `docs(evidence): slice <N>` commit carrying the new measurement.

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
record. The wipe PR's description and the doctrine say "specs, plans, handover and evidence",
and the doctrine says plainly that the wipe removes the folder from the branch, not from the
history: an image linked at its commit stays readable to anyone who can read the repository.

### 14. Rules this amends

Each of these changes an existing rule of the doctrine or a command, by name:

- **"The PR body is not rewritten" on a fix-up** (`/implement-stack` § Fix-up): the text
  between the `evidence` markers and the evidence lines of `## Needs you` are now rewritten;
  nothing else is.
- **"Above the fold and short"** (doctrine § Pull requests): `## Evidence` is the one section
  allowed above the fold at its full length. A failing row hidden below the fold is an
  anti-goal; the 40-row limit bounds it.
- **The order of a slice PR's sections**: TL;DR, Why, Needs you, Evidence, then the fold.
- **The implementer's allowed plan edits**: `**Proves:**` is excluded.
- **"Transient" documents**: evidence is the one kind whose content outlives the wipe, in
  history and through commit-linked images.
- **"Nothing else is ever written" in `## Needs you`**, in the body and in the fix-up
  comment: it gains evidence lines — a failing or unmeasured row, a run that produced
  nothing usable, a repair that broke the gates.
- **"A fixer that cannot reach green" as a terminal state**: not for the repair pass (§ 9).
- **The load-bearing invariants**: the lines under § Load-bearing lines this adds.
- **The wipe's description and the doctrine's "transient specs, plans, handover"**: they add
  "and evidence".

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
- **The implementer and the fixer get every tool the session has** (the human's choice).
  Without it the implementer cannot measure a design match, so it cannot loop toward it.
  Declined: keeping them on files and shell commands only.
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

Spec review round 1:

- *Declined, not worth it:* giving this feature obligations of its own in its last slice.
  The fixture dry runs this repository already requires cover the same ground, and an
  obligation on the evidence agent measured by the evidence agent proves little.
- *Forwarded to the plan gate:* how long commits linked by id survive a restack or a deleted
  branch.
- *Forwarded to the plan gate:* every slice covers the template, this repository's own
  rendered copy and the plugin's render, as the drift tests require.

Spec review round 2 (adversarial, security and the security follow-up):

- *Applied, overriding an earlier call:* a spec without the section is always refused, so a
  stack already in progress needs a one-time two-line edit. The earlier "reviewed means none"
  rule let a new spec skip the section after any round.
- *Applied:* the agent no longer restores files itself; the orchestrator restores the paths a
  kind declares, so an agent that edited code and put it back would still be caught.
- *Forwarded to the plan gate:* whether the orchestrator can see every tool name, since some
  connector tools are loaded only when searched for; a false STOP there must be avoided.
- *Forwarded to the plan gate:* the exact private temporary directory for the moved folder
  and the parent checkout.

Plan review:

- **Bubbled up from plan review (round 1)** — § 8's description of `results.json` now matches
  the schema the plans build and § 10's own example shows: per obligation an id, a heading
  and the artefact files with their captions, and per row a label, expected, measured,
  status and an empty reason. The earlier sentence (a claim per obligation, artefact files
  per row) disagreed with both, and the schema is a load-bearing line.
- **Bubbled up from plan review (round 1)** — in a fix-up the frozen objective is taken from
  the slice's tip before the fix-up, not from its parent, because a parent that gained plans
  or a spec since would stop a slice not yet rebased on it, falsely; and the evidence folder
  is moved out of the tree uncommitted (§ 8, § 11), so no commit that removes it ever exists:
  a review never shows the evidence as deleted, and a fix-up that changed no code leaves the
  branch as it was.
- **Bubbled up from plan review (round 2)** — without an install, the tools check before the
  first slice (and at the start of a fix-up run) resolves every remaining slice's objective
  once and keeps it for the whole run; each slice's evidence agent is given that copy, and the
  freeze does not resolve kinds again (§ 6, § 8, § 11). Kinds there live in project memory,
  outside any commit, so the commit check that stops an author of the code from loosening a
  kind in `AGENTS.md` could not see an implementer loosening one that a later slice would then
  freeze as its objective.

Calls made while writing this, open to correction:

- An obligation without a kind carries its own Tools line (a sixth, optional line).
- An evidence agent that changes anything outside the evidence folder is a STOP.
- The 40-row and five-line limits in the PR body.
- Restacked slices get new links, not new measurements.
- A text file in the evidence holding an ignored `.env*` value longer than eight characters
  is a STOP.

## Unknowns to settle in the first slice that opens a real PR with images

- Whether an image linked at a commit renders inline in the PR of a private repository, on
  GitHub and on GitLab. If it does not, the section shows the same link as a clickable line
  and the rest of the design stands.
- How long a commit linked by its id survives once its branch is restacked or deleted (it
  lives on through the host's PR references). Forwarded to the plan gate.

## Load-bearing lines this adds

Parsed by `evidence`, and refused by `/hitl:customize` like the existing ones: the
`## Proof obligations` heading and its `### O<N> —` headings; the `None beyond the tests.`
line; the `**Proves:**` header line of a slice plan; the `## Evidence kinds` heading of
`AGENTS.md` and the **Touches** part of a kind; the `results.json` schema; the `evidence` markers in a PR body.

## Delivery slices

1. **Declare.** A spec can carry proof obligations and the spec gate checks them: the section
   and its five parts in the doctrine, kinds in both install modes (the `evidence-kind` fact
   type), the evidence pass in both entry commands, the reviewers' checks, `evidence list`,
   and a fixture spec with one sound and one unsound obligation.
2. **Assign.** Every obligation is proved by exactly one slice: `**Proves:**`,
   `evidence check`, `/review-plan` and the plan reviewer, fixture plans.
3. **Prove.** A slice PR shows its evidence: the tools check (`evidence tools`), the frozen objective and its STOPs, the implementer and fixer tool lists, the implementer's brief, `evidence render`, the secret checks, the
   `evidence` agent, the repair pass, the commit and its links, `## Evidence` and the
   `## Needs you` lines, the wipe wording, and a fixture the agent can be run on whose
   obligation a shell command can measure, with one row planted to fail.
4. **Keep current.** Fix-ups measure again and replace the section; restacked slices get new
   links; the umbrella PR summarises (`evidence summary`); the README's two worked examples.

## Left to the builder

- The script's file layout and whether `evidence` is one script with five subcommands (`list`, `check`, `tools`, `render`, `summary`).
- The exact wording of the agent's prompt and of the reviewers' added checks.
- How the PR shim reads an existing body to replace the text between the markers.
- The link form per host.
- Where a throwaway checkout of the parent is created.
