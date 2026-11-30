# HITL — human-in-the-loop delivery

<!-- hitl:mode installed -->
These rules apply to **every** feature and bugfix in this repository. Repo-specific
conventions (stack, local gates, domain) live in `AGENTS.md`; domain ground truth, when a
repo has one, lives in `CONTEXT.md`. This file is the portable doctrine: what the agents
and commands under `.claude/` read by name.
<!-- hitl:mode no-install -->
These rules apply to **every** feature and bugfix run through hitl in this repository.
Standards come from the repository's own `AGENTS.md`/`CLAUDE.md` when present and from the
project memory in the hitl context block; domain ground truth, when a repo has one, lives in
`CONTEXT.md`. This doctrine ships with the hitl plugin and is not in the repository: it is
what the plugin's `/hitl:` commands and agents read by name.
<!-- hitl:mode end -->

## Delivery chain

<!-- hitl:knob small-lane -->
Every feature and behaviour change in this repository runs the chain below. There is no
smaller lane: "bounded", "one field", "obvious" and "trivial" are descriptions of the
artefacts' *size*, never grounds to skip a gate. The brainstorming skill's bounded path is
not available here.

<!-- hitl:knob review-rounds -->
```dot
digraph chain {
    "Brainstorm (ends with the evidence pass)" -> "Spec committed" -> "/review-spec (≤2 rounds; you triage; human answers YOUR CALL)";
    "/review-spec (≤2 rounds; you triage; human answers YOUR CALL)" -> "Human approves spec" -> "Plans committed (writing-plans)";
    "Plans committed (writing-plans)" -> "/review-plan (≤2 rounds; bubble-up to spec)" -> "handover agent writes docs/superpowers/handover/<feature>.md";
    "handover agent writes docs/superpowers/handover/<feature>.md" -> "Design session ends; print the launch line";
    "Design session ends; print the launch line" -> "New session: /implement-stack <handover>" [style=dashed, label="human starts it"];
    "New session: /implement-stack <handover>" -> "per slice: implementer -> slice reviewer -> fixer -> evidence -> PR" -> "draft umbrella PR; STOP";
}
```

### Gates and who decides

- **Spec gate.** After the spec is committed, run `/review-spec`. You triage every finding
  (APPLY / YOUR CALL / DECLINE); design decisions go to the human one at a time. Stop for
  approval only after the loop has converged. The spec's proof obligations are checked in the
  same loop (see § Proof obligations).
- **Plan gate.** After the plans are committed, run `/review-plan`. Same loop; a plan
  finding that is a spec gap is fixed in the spec and recorded there (bubble-up). On
  convergence the handover agent runs by itself and the session ends.
- **Code gate.** The PR is the gate. The orchestrator (`/implement-stack`) and its reviewer
  (`/review-slice`) decide every code-level finding and record declines in the PR body
  under `## Review decisions`, which begins with the review mode in words, then the
  declines, in plain words about what a user or the data would experience — never code
  vocabulary.
<!-- hitl:knob review-rounds -->
- **Rounds.** One is too few, two is good, three is too many. Round 2 runs only if triage
  changed the artefact. Never a third.

### Review modes

A feature is reviewed in one of three modes, set by the human once per spec in a
`**Review mode:**` header line, one of three values: `simple`, `elaborate` or `complete`.
Each mode is one step heavier than the last. `/review-spec` asks for it when a
spec has no line and no review recorded yet; no agent sets or changes it otherwise. A spec
with a round recorded and no line is simple.

- **Simple** is the chain as described above.
- **Elaborate**, at the spec gate: round 1 is the cold review. Round 2 always runs, whether
  or not round 1 changed the spec, and is the adversarial reviewer alone, then its triage.
  Two recorded rounds, never a third, whatever the round count has been tuned to.
- **Complete**, at the spec gate: round 1 is the cold review. Round 2 always runs, whether
  or not round 1 changed the spec, and is an adversarial reviewer and a security reviewer
  in parallel, neither told about the other, then a short security follow-up on the
  adversarial findings, then one merged triage. Two recorded rounds, never a third,
  whatever the round count has been tuned to.

- **Elaborate**, at the code gate, per slice: the cold slice review, its triage and the
  fixer, as in simple mode; then the adversarial reviewer alone, on the slice's diff including those fixes; its triage; a second fix.
  The second fixer's commits are not reviewed again — no third review. A second review that
  produced nothing is a STOP, never an approval. The PR's `## Review decisions` covers both
  steps.
- **Complete**, at the code gate, per slice: the cold slice review, its triage and the
  fixer, as in simple mode; then the adversarial and the security reviewer, with the same
  follow-up, on the slice's diff including those fixes; one merged triage; a second fix.
  The second fixer's commits are not reviewed again — no third review. A second review that
  produced nothing is a STOP, never an approval. The PR's `## Review decisions` covers both
  steps.
- `/implement-stack` reads the mode once per slice, from the spec(s) the handover document
  lists: any `complete` wins, then any `elaborate`, no line is simple, and an invalid value or a listed spec that
  does not exist is a STOP, never simple.

### The Stop hook

<!-- hitl:mode installed -->
You cannot end your turn while a spec or plan in the working tree lacks a
`**Reviewed:**` line. The loop commands write that line when a round completes (or a
`failed` line when the reviewer produced nothing). A pre-workflow artefact is hand-marked
`**Reviewed:** grandfathered (<date>)`. Do not fight the hook; run the loop.
<!-- hitl:mode no-install -->
The hitl plugin declares the hook. It acts only in a worktree `/hitl:brainstorming` started
(registered as the active feature), and there it checks only the feature's own specs and
plans — the ones that do not exist at the merge-base with the base branch. You cannot end
your turn while one of them in the working tree lacks a `**Reviewed:**` line. The loop
commands write that line when a round completes (or a `failed` line when the reviewer
produced nothing). There is no hand-mark for older documents: specs and plans that predate
the feature are not checked. Do not fight the hook; run the loop.
<!-- hitl:mode end -->

### Terminal states

- Design session: the spec awaiting approval; the plans awaiting the handover; a round-2
  blocker the human must resolve.
- Implementation session: the whole stack done with a draft umbrella PR open; a blocked
  implementer; a fixer that cannot reach green (a fixer acting on review findings — never the
  evidence repair pass); a plan that needs a design change; a missing evidence tool or an
  undefined kind, before the first slice; an evidence rule broken (§ Proof obligations).
- Nothing merges. The human reviews the stack.

### Rationalizations — and why they are wrong here

| Thought | Reality |
|---|---|
| "It's bounded / one field / a config change — no spec" | Size shrinks the spec, never the gate. Write the short spec; run the loop. |
| "I'll write the plan in the same turn as the spec" | Two deliverables, one gate between them. Commit the spec, run `/review-spec`, stop. |
| "The design is obvious, I'll start while they read" | Starting is the thing being approved. Present, then wait. |
| "The reviewer said APPROVED, so we're done" | The verdict is noise across runs. Triage decides; the round rule decides. |
| "This finding is accurate, so fold it in" | Accurate is not the bar. Scope, altitude and proportionality are. |
| "The reviewer flagged a gap; fix it in this slice" | Check the stack table first. If a later slice owns it, it is DEFERRED. |
| "The cold review was clean, skip round 2" | In elaborate and complete mode round 2 always runs. A clean cold review is why it was not the cold reviewer's job to find it. |
| "Nothing here needs showing, so no section" | The section is never absent. Write `None beyond the tests.` and one sentence saying why. |
<!-- hitl:mode installed -->
| "The hook is blocking me for no reason" | It found an unreviewed artefact. Run the loop or mark the artefact. |
<!-- hitl:mode no-install -->
| "The hook is blocking me for no reason" | It found an unreviewed artefact of this feature. Run the loop. |
<!-- hitl:mode end -->

### Where things live

<!-- hitl:mode installed -->
`.hitl/HITL.md` (this doctrine) · `.hitl/review-context.md` (repo-specific reviewer
context) · `.hitl/manifest.json` (install metadata written by `/hitl:init`; its presence tells
the hitl plugin's commands and Stop hook that this repository is installed) ·
`.claude/agents/` (reviewer, implementer, fixer, evidence, handover agents) · `.claude/commands/`
(`/review-spec`, `/review-plan`, `/handover`, `/implement-stack`, `/umbrella-pr`) ·
`.claude/hooks/` and `.claude/settings.json` (the Stop hook above, declared for everyone who
clones the repo) · `.claude/reviews/` (gitignored review output) · `.claude/worktrees/` (gitignored design-session worktrees) · `scripts/hitl/` (the PR shim and the wipe
builder) · `docs/superpowers/` (transient specs, plans, handover and evidence).

The scripts under `scripts/hitl/` need Node 20+.
<!-- hitl:mode no-install -->
Three places, and nothing hitl-owned is committed to the repository except the feature's
documents.

- **The hitl plugin** (its root is the `Plugin root` line of the hitl context block): the
  commands (`/hitl:brainstorming`, `/review-spec`, `/review-plan`, `/handover`,
  `/implement-stack`, `/review-slice`, `/umbrella-pr`), the reviewer, implementer, fixer,
  evidence and handover agents, this doctrine, the PR shim and the Stop hook above.
- **This machine:** `~/.hitl/projects/<key>/` — the project memory (local gates, reviewer
  context, PR sections, quirks, evidence kinds) and the archive of finished features' documents.
- **The repository:** `docs/superpowers/` (transient specs, plans, handover and evidence) on the feature
  branch; `.claude/worktrees/` (design-session worktrees) and `.claude/reviews/` (review
  output), both hidden through the clone's own `.git/info/exclude`, never `.gitignore`.
<!-- hitl:mode end -->

## Feature branches

<!-- hitl:mode installed -->
- **Always** create a dedicated feature branch off up-to-date `main` at the start of design.
  Do not commit feature work directly on `master` / `main`.
<!-- hitl:mode no-install -->
- **Always** create a dedicated feature branch off the up-to-date base branch at the start of
  design. Do not commit feature work directly on the base branch.
<!-- hitl:mode end -->
- **A design session runs in its own worktree.** The first action of any session that begins
  the chain — a brainstorm, a grill, a design discussion — before it reads any code, is to put
  itself in its own worktree on the feature branch:

  ```bash
  MAIN=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
  git fetch origin
  git ls-remote --exit-code --heads origin feat/<topic> >/dev/null && { echo "collision: origin/feat/<topic> exists — ask the human"; exit 1; }
<!-- hitl:mode installed -->
  git worktree add "$MAIN/.claude/worktrees/<topic>" -b feat/<topic> origin/main
<!-- hitl:mode no-install -->
  git worktree add "$MAIN/.claude/worktrees/<topic>" -b feat/<topic> <base>
<!-- hitl:mode end -->
  ( cd "$MAIN" && inc=(-x .env -x '.env.*') && { [ ! -f .worktreeinclude ] || inc=(-X .worktreeinclude); } \
    && git ls-files -z -oi --exclude-standard --directory | grep -zv '/$' \
    | xargs -0r git --literal-pathspecs ls-files -z -oi "${inc[@]}" -- \
    | while IFS= read -rd '' f; do t="$MAIN/.claude/worktrees/<topic>/$f"; [ -e "$t" ] || { mkdir -p "${t%/*}" && cp -p "$f" "$t"; }; done )
  git branch --unset-upstream feat/<topic>
  git worktree lock --reason "hitl design session: <topic> on feat/<topic>" "$MAIN/.claude/worktrees/<topic>"
  ```

  then `EnterWorktree` with `path: $MAIN/.claude/worktrees/<topic>`. `<topic>` is kebab-case,
  chosen from the request; the prefix follows the naming bullet below (`fix/<topic>` for a
<!-- hitl:mode installed -->
  bugfix, in the branch and the lock reason alike). Another session in the same checkout can
  switch its branch at any time; a worktree is the only checkout nobody else moves.
<!-- hitl:mode no-install -->
  bugfix, in the branch and the lock reason alike). Another session in the same checkout can
  switch its branch at any time; a worktree is the only checkout nobody else moves.
  `<base>` is the ref to branch from, as `/hitl:brainstorming` resolved it: the fetched
  remote branch `origin/<Base>`, where `<Base>` is the `Base:` line of the hitl context — never
  the bare local branch, which may be missing or stale. In a repository with no remote, skip
  the `git fetch origin` and `git ls-remote` lines; `<base>` is then the local default branch
  itself. `/hitl:brainstorming` runs this procedure and registers the worktree as the active
  feature, also when the session was already in it or the human chose to reuse it.
<!-- hitl:mode end -->
  - *Already in this topic's worktree* — the session's git root is a linked worktree (`git
    rev-parse --git-dir` differs from `--git-common-dir`) on this topic's branch: stay, create
    nothing, and lock it with the reason above if it is not locked. Any other linked worktree
    (another topic, a `claude -w` worktree) does not count.
  - *Collision* — after the fetch, if the path, the local branch or `origin/<branch>` already
    exists, ask the human whether to reuse it or pick another name. Never overwrite or delete.
    `git worktree add` refuses the first two itself; the `ls-remote` line stops on the third.
  - *Ignored setup files* — a new worktree has none of the git-ignored files the main checkout
    has, such as the `.env` a devcontainer setup script wrote, so builds and type checks fail
    in it. The `( cd "$MAIN" … )` line copies them over: the ones the repository's
    `.worktreeinclude` lists (gitignore syntax, the file Claude Code reads for its own
    worktrees), else every `.env` and `.env.*`. Only git-ignored files are copied, never one
    inside an ignored folder such as `node_modules/`, and never over a file the worktree
    already has. Run it also when staying in, or reusing, an existing worktree.
  - The implementation session runs in the same worktree (the launch line `cd`s into it), and
    the worktree stays until the umbrella PR merges.
- Name it by intent, e.g. `feat/expense-details`, `fix/port-in-use`.
- That branch is the **integration target**, not a slice. It holds the umbrella
<!-- hitl:mode installed -->
  spec + slice plans. Slice 1 is a *separate* branch; do not open
  `feat/<topic> → main` as the first slice PR.
<!-- hitl:mode no-install -->
  spec + slice plans. Slice 1 is a *separate* branch; do not open `feat/<topic>` → the base
  branch as the first slice PR.
<!-- hitl:mode end -->
  A one-slice feature is stacked like any other: one slice branch on the feature branch,
  one draft umbrella PR opened after the slice merges into it — it carries the feature's
  code; the documents have left through the wipe PR before it merges.
- Prefer small, frequent commits (one logical TDD cycle per commit is fine).

## Stacked PRs (slices land on the feature branch)

- Each slice gets its own branch (`feat/<topic>-slice-N` or `slice/...`), created
  off the previous slice (slice 1 off the feature branch).
<!-- hitl:mode installed -->
- Open each slice PR against its **parent**, never against `main`:
<!-- hitl:mode no-install -->
- Open each slice PR against its **parent**, never against the base branch:
<!-- hitl:mode end -->
  slice 1 → feature branch; slice N → slice N−1, or the feature branch once slice N−1 has
  merged into it. Targeting the parent keeps each PR's diff to just that slice.
<!-- hitl:mode installed -->
- Merge slices into the feature branch in order (1 → N). Rebase the feature
  branch from `main` as needed. Then open one PR: feature branch → `main`.
<!-- hitl:mode no-install -->
- Merge slices into the feature branch in order (1 → N). Rebase the feature
  branch from the base branch as needed. Then open one PR: feature branch → the base branch.
<!-- hitl:mode end -->
- The handover document (`docs/superpowers/handover/<feature>.md`, written by the handover
  agent) carries the stack table — branch, parent, status, owns — and `/implement-stack`
  reads branch names and parents from it, never from a rule of its own. Once a slice merges,
  the next slice's parent is the feature branch.

## Test-driven development

<!-- hitl:mode installed -->
- **Every behavior change is TDD.** The failing test is written at the layer the repo's
  standards name for that kind of change (`AGENTS.md`); the tier order there decides.
<!-- hitl:mode no-install -->
- **Every behavior change is TDD.** The failing test is written at the layer the repo's
  standards name for that kind of change (the repository's own standards files, when it has
  them, and the gates in the hitl context); the tier order there decides.
<!-- hitl:mode end -->
- Vertical slices only: one failing test → minimal implementation → pass → commit.
  Do **not** write a bulk of tests first and implement afterward.
- Prefer tests that exercise public behavior (HTTP for an API; user-visible UI or schema
  contracts for a web app) over tests coupled to private internals.
- Red → green → refactor. Never skip the failing-test step.
- If the app under change has no test runner yet, add the minimal harness as part
  of the first TDD task for that app — do not ship untested logic.
- **What the mandate covers.** Application behaviour, and repository scripts with
<!-- hitl:mode installed -->
  behaviour of their own — including `.claude/hooks/` and the scripts this workflow
  installs. Pipeline and hook *configuration* — workflow YAML, CI runner scripts, commit-hook
<!-- hitl:mode no-install -->
  behaviour of their own — including the scripts this workflow ships. Pipeline and hook
  *configuration* — workflow YAML, CI runner scripts, commit-hook
<!-- hitl:mode end -->
  config, linter and formatter configs — is validated by a human watching it run, never by
  a test written to satisfy this rule. A test whose only purpose is to make CI code "TDD"
  is a finding, not a merit.
<!-- hitl:mode installed -->
- **The mandated local gates** are the ones `AGENTS.md` names for this repository. CI is
  the backstop, not the first run: they are run before a PR opens.
<!-- hitl:mode no-install -->
- **The mandated local gates** are the gates in the hitl context block for this repository.
  CI is the backstop, not the first run: they are run before a PR opens.
<!-- hitl:mode end -->

## Specs and plans

- Specs and plans are **transient per-feature artifacts**, not permanent records.
  They live under `docs/superpowers/` for the life of a feature branch, and leave it through
  the generated `<feature branch>-wipe` PR, merged last — after every slice, before the
  umbrella PR. Documents that reached the base branch because the wipe PR did not merge
  first are deleted by hand, in one commit; nothing else removes them. Evidence under
  `docs/superpowers/evidence/` leaves the branch the same way and is the one kind of document
  whose content outlives the wipe: the wipe removes the folder from the branch, not from the
  history, so an image a PR links at its commit stays readable to anyone who can read the
  repository.
<!-- hitl:mode no-install -->
  A copy is archived on this machine under `~/.hitl/projects/<key>/features/`.
<!-- hitl:mode end -->
<!-- hitl:mode installed -->
- Nothing durable may reference them. A rule that must outlive the feature belongs
  in `CONTEXT.md` (domain), `AGENTS.md` (repo standards) or this file (workflow) — not in a
  spec.
<!-- hitl:mode no-install -->
- Nothing durable may reference them. A rule that must outlive the feature belongs in the
  project memory (see § Project memory) — or in the repository's own `CONTEXT.md` (domain),
  when it has one — not in a spec.
<!-- hitl:mode end -->
<!-- hitl:mode installed -->
- Follow the plan task-by-task; keep Global Constraints in the plan aligned with
  this file and `AGENTS.md`.
<!-- hitl:mode no-install -->
- Follow the plan task-by-task; keep Global Constraints in the plan aligned with
  this file, the repository's own standards files, when it has them, and the gates in the
  hitl context.
<!-- hitl:mode end -->
- A spec may carry a **`**Review mode:**`** line in its header block —
  `simple`, `elaborate` or `complete` (see § Review modes). Case, surrounding whitespace and one trailing period are
  ignored; any other value is refused, never read as simple.
- A spec may carry a **`**Ticket:**`** line in its header block — `none`, or one Markdown
  link `[<label>](<url>)` to the feature's ticket in any tracker. `/review-spec` asks for it
  once, when a spec has no line and no review recorded yet; otherwise only the human changes
  it. hitl never fetches from the tracker. A malformed line is refused at the spec gate and
  skipped, with a report, when a PR body is written — it never stops an implementation run.
- Every spec carries a `## Proof obligations` section: its obligations, or
  `None beyond the tests.` and why (see § Proof obligations).
- Every slice plan declares **`**Owns:**`** in its header block — the lines between
  the `#` title and the first `##` heading — stating the one capability that slice is
  responsible for. The handover agent copies it into the stack table's `owns` column,
  which the slice reviewer reads to tell a deferred gap (DEFERRED) from a forgotten one
  (MISSING), and only the header block is parsed, so an `Owns:` line quoted inside a task
  body is ignored.
- Every slice plan declares **`**Proves:**`** in its header block — the ids of the proof
  obligations that slice demonstrates, comma separated, or `none`. Only the header block is
  parsed, so a `**Proves:**` line quoted inside a task body is ignored (see § Proof
  obligations).
- Plans in a stack are named `<YYYY-MM-DD>-<feature>-slice-<N>-<label>.md`, where
  `<feature>` and `<label>` are non-empty **kebab-case** and `<N>` is a positive
  integer with no leading zeros. `<feature>` is the stack key and the date is not
  part of it, so plans written on different days still group together. At most one
  in-flight stack may use a given `<feature>` key at a time.
  The handover agent derives branch names from these labels, so the naming discipline
  lives here and in plan review.
- A spec is named `docs/superpowers/specs/<YYYY-MM-DD>-<topic>-design.md`. The review
  commands derive the review file's topic from these names — the spec basename without its
  date and `-design` for a spec review, `<feature>` for a plan review, `<feature>-slice-<N>`
<!-- hitl:mode installed -->
  for a slice review — and write it to the gitignored `.claude/reviews/`.
- Every spec and plan carries a `**Reviewed:**` header line (between the title and the
  first `##`) once its review loop has run: `round N (<date>)`, `round N failed (<date>) —
  <reason>`, or `grandfathered (<date>)`. A `Stop` hook refuses to end a session's turn
  while an artefact in the working tree lacks it.
<!-- hitl:mode no-install -->
  for a slice review — and write it to `.claude/reviews/`, hidden through
  `.git/info/exclude`.
- Every spec and plan carries a `**Reviewed:**` header line (between the title and the
  first `##`) once its review loop has run: `round N (<date>)` or `round N failed (<date>) —
  <reason>`. Documents that predate the feature are not checked. A `Stop` hook refuses to
  end a session's turn while one of the feature's artefacts in the working tree lacks it.
<!-- hitl:mode end -->

## Proof obligations

A proof obligation is one thing the human would otherwise check by hand, written in the spec
so that an agent can check it and show the result. Obligations live in the spec's
`## Proof obligations` section.

```
### O1 — The Settings screen matches its design

- **Kind:** figma-match
- **Claim:** what must be true.
- **Reference:** what it is compared against (a design frame URL, an expected end state).
- **Method:** how it is measured, step by step.
- **Pass rule:** when a row counts as passing.
- **Artefact:** what the PR must show.
- **Tools:** what the method needs
```

- **Kind** is optional: it fills the parts the kind defines. **Tools** is written only when no
  kind supplies it.

- The id `O<N>` is a positive integer without leading zeros, unique across every spec on the
  feature branch; a second spec on the branch continues the numbering.
- An obligation that names a kind takes its Method, Pass rule, Artefact and Tools from the
  kind; a part written in the obligation replaces the kind's. Claim and Reference are always
  written in the obligation.
- An obligation is valid only if an agent that was not in the design conversation could carry
  it out without asking anything.
- A feature with nothing to show beyond its tests writes `None beyond the tests.` as the
  section's body, followed by one sentence saying why. The section is never absent and never
  empty.
- Ordinary unit and integration tests are not obligations; they stay under the test-driven
  rule and the local gates. A test the human wants to *see* run (an end-to-end suite) is an
  obligation whose method is "run this command" and whose artefact is its result.

### Kinds

hitl ships the shape and no kinds. A kind is a reusable recipe for obligations a repository
asks for often. It states **Method**, **Pass rule**, **Artefact**, **Tools** and, optionally,
**Applies when** (the standing default, "any change to a screen") and **Touches** (tracked
paths the method's own tooling rewrites as a side effect), one `- **<Part>:** <text>` bullet
each. Tools is a comma-separated list of `command: <name>` (a program that must be on the
PATH) and `tool: <name>` (a tool the Claude session must have, such as one a connector
provides).

<!-- hitl:mode installed -->
Kinds live in `AGENTS.md` under `## Evidence kinds`, one `### <kind-name>` (kebab-case) per
kind, and nothing else is read.
<!-- hitl:mode no-install -->
Each kind is a project-memory fact of type `evidence-kind` named after the kind, whose body is
the kind's bullets. It reaches every command through the hitl context block like any other
fact. It lives on this machine: a colleague running the same stack on another machine without
the same fact gets the kind refused as undefined.
<!-- hitl:mode end -->

### The evidence pass

After the approach is chosen and before the spec is written, the design conversation runs the
evidence pass, one question at a time:

1. What would you check by hand before merging this?
2. For each answer: compared against what?
3. Which of this repository's kinds apply? (Every kind whose *Applies when* fits the feature
   is proposed; the human keeps or drops each.)
4. What must you see in the PR to stop checking by hand?

The pass ends with the obligations played back to the human, then written into the spec. In a
design session that began with a grill, the obligations the pass adds are new, not a
reopening of the grill's settled decisions; obligations the grill already settled are played
back, and only what they leave open is asked.

### At the spec gate

There is no new gate and no new document: `/review-spec` reviews the section with the rest of
the spec. The reviewers report **MISSING** (no section or an empty one, an obligation without
one of its parts, a kind the repository does not define), **UNCLEAR** (an obligation an agent
outside the conversation could not carry out without asking) and **UNPROVEN** (a pass rule
that would pass without the claim being true).

<!-- hitl:mode installed -->
A script, `node scripts/hitl/evidence.mjs list`, reads the section so that nothing downstream
depends on an agent's reading of it.
<!-- hitl:mode no-install -->
A script, the plugin's `evidence.mjs list`, reads the section so that nothing downstream
depends on an agent's reading of it.
<!-- hitl:mode end -->
`/review-spec` runs it on every round, before the reviewer. A refusal does not stop the
review: it enters the triage table as a MISSING finding, one row per reason. It can only be
APPLY or YOUR CALL — never declined. The human answers that YOUR CALL in one of two ways: fix
the obligation now, or replace the section with `None beyond the tests.` and one sentence
saying why. A spec with no section at all is always refused, whatever its `**Reviewed:**` line
says; the fix is two lines by hand, in one commit: the heading, and `None beyond the tests.`
with a reason.

### At the plan gate

- Every obligation is proved by exactly one slice: the slice after which its claim is true.
- A script checks it: `evidence check` refuses an obligation no plan proves, one two plans
  prove, an id no spec has, a plan without the line, and a value that is not `none` or ids.
  `/review-plan` runs it before the reviewer on every round and once more before the
  handover. As at the spec gate, a refusal does not stop the review and enters the triage
  table, one row per reason; it can only be APPLY or YOUR CALL — never declined — and the
  handover does not run while the script refuses.
- The line's value is `none` or ids like `O1, O2`, each id once. Surrounding whitespace, a
  trailing `\r`, spaces around commas and one trailing period are ignored; `none` and the ids
  are case-sensitive.
- When a spec says `None beyond the tests.`, every plan says `**Proves:** none`. When every
  spec says so, a plan without the line is read as `**Proves:** none`, so a stack already in
  progress needs only the spec's one-time edit.
- `**Proves:**` is not one of the plan edits the implementer may make: which slice proves an
  obligation is a design decision.
- The stack table does not change. Whoever needs a slice's obligations reads the plan.
- An obligation is measured only in the slice that proves it. A later slice that changes the
  same screen does not measure it again — an accepted gap, the price of not re-measuring the
  finished branch.

### Proving

- **Tools first.** Before the first slice, `/implement-stack` checks every tool the remaining
  slices' obligations need, for the whole stack; a missing one, or an undefined kind, is a
  STOP and no slice starts. A `tool:` name counts as present when the session has it, lists it
  as available on search, or a search for it (the text before a trailing `*`) finds it.
- **The objective is frozen.** The obligations and resolved kinds the measurement is held to
  are taken when the slice starts, never read from the slice branch. A commit by the
  implementer or a fixer that changes a spec's `## Proof obligations` section, a
  `## Evidence kinds` section or a plan's `**Proves:**` line is a STOP, on every slice — a
  slice that proves none is checked too, since a later slice's objective is read from it.
<!-- hitl:mode installed -->
  It is taken from the slice's parent, at a commit.
<!-- hitl:mode no-install -->
  Kinds live in project memory, in no commit, so every remaining slice's objective is
  resolved once, before the first slice, kept for the whole run and never resolved again.
<!-- hitl:mode end -->
- **The implementer measures privately.** It works toward each obligation and measures as
  often as it needs, but its measurements are scratch: only the evidence agent's measurement
  reaches the PR.
- **Tools and their bounds.** The evidence agent, the implementer and the fixer have every
  tool the session has, to build and measure the slice only. Around the evidence run the
  orchestrator checks HEAD, the branch, tracked and new files, `.claude/settings.local.json`,
  the git hooks and the repository's git config, each a STOP, and restores the paths a kind's **Touches** names; a script
  does the comparing (`evidence.mjs guard`). A **Touches** path that is not one file of the
  repository outside the evidence folder is refused, by the tools check before the first slice
  and again by the guard. What cannot be checked: side effects outside the repository — a
  connector's writes, a comment on a PR — forbidden by instruction only, the expected route
  being an instruction planted in a page or a design frame the agent reads; and, on a resumed
  slice, an earlier evidence commit is recognised by its subject and paths, which an
  implementer could imitate — the folder is emptied and measured again regardless.
- **The folder's lifecycle.** No commit removes the evidence folder: the orchestrator moves it
  out of the tree uncommitted before a run and commits only what replaces it
  (`docs(evidence): slice <N>`). Every other commit that touches it is a STOP, and the slice
  review leaves it out of its diff, so it is never a finding.
- **One repair pass.** When a row fails, one fixer gets every failing row by its label, then
  the slice is measured again from scratch. Never a second pass; its commits are not reviewed
  again; it is undone, in one revert commit, when it breaks the gates. `not-measured` rows
  never go to it.
- **Evidence never stops the stack.** A row still failing after the repair is shown in the PR
  with its reason, or as `no reason given after one repair`.
- **Published for good.** Artefacts are committed, pushed and linked at their commit, so
  nothing secret or personal may be captured. The folder is refused when it holds a symlink or
  a value longer than eight characters from an ignored `.env*` file; a `.env*` file inside an
  ignored folder is never read. A link to a commit lives as long as the host keeps that
  commit, which hitl does not control; where the image does not render, the caption is the
  link.
- **Fix-ups measure again.** A fix-up that changes a slice's code measures that slice's evidence again,
  after its fixers, with the same one repair pass.
- **The folder during a fix-up.** The evidence folder is out of the tree for the whole fix-up
  section — moved, never committed as removed: a fix-up that changed no code moves it back and
  commits nothing. Its agents are told it is absent on purpose, and a commit by anyone but the
  orchestrator that touches it is a STOP, checked after the fixers of every fix-up.
<!-- hitl:mode installed -->
  In a fix-up the objective is frozen from the slice's tip before the fix-up, not from its
  parent.
<!-- hitl:mode no-install -->
  In a fix-up the objective is the copy the fix-up run's own tools check kept, and the
  objective's text is held to the slice's tip before the fix-up, not to its parent.
<!-- hitl:mode end -->
- **Restacked slices are re-linked.** Slices restacked on a fixed-up slice are not measured
  again: their PR bodies are linked to their new evidence commits.
- **The umbrella summary.** `/umbrella-pr` refreshes the umbrella PR's `## Evidence` whenever
  it refreshes the stack, from the slices' results on the feature branch (merged slices) or
  the slice's branch; once the wipe has merged the section stays as it last was; nothing is
  measured again.

## Review gates

<!-- hitl:mode installed -->
Three cold reviewers plus, in elaborate and complete mode, an adversarial reviewer and, in
complete mode, a security reviewer, all
Claude subagents under `.claude/agents/`, all reporting in one
<!-- hitl:mode no-install -->
Three cold reviewers plus, in elaborate and complete mode, an adversarial reviewer and, in
complete mode, a security reviewer, all
Claude subagents shipped by the hitl plugin, all reporting in one
<!-- hitl:mode end -->
taxonomy of six types — MISSING · UNCLEAR · CONFLICTS · BREAKS · UNPROVEN · MIS-SLICED —
plus DEFERRED, which is used only when reviewing a slice (a spec or plan review has no
stack table to defer against).

<!-- hitl:knob reporting-cap -->
All three carry three severities and a reporting cap (every blocker, at most five majors,
minors listed one line each):

<!-- hitl:knob review-rounds -->
- `/review-spec` — the umbrella spec, at most two rounds; the human answers YOUR CALL
  findings one at a time; the proof obligations section is read by a script first, and what
  it refuses is a finding that cannot be declined.
- `/review-plan` — every slice plan of the feature as one batch against the spec, at most
  two rounds; a plan finding that is a spec gap is fixed in the spec (bubble-up) without
  reopening its review. On convergence the handover agent writes the handover document.
- `/review-slice` — one slice branch's merge-base diff against its parent, its plan and the
  stack table; run once per slice by `/implement-stack` before the PR opens. A gap a later
  slice owns is DEFERRED and is never fixed in the current slice.

Two further reviewers, `adversarial-reviewer` and `security-reviewer`, run only in the
heavier modes (see § Review modes): the adversarial reviewer in elaborate and complete mode,
the security reviewer in complete mode only, at the spec gate and again at the code gate on
every slice. There, in elaborate and complete mode, `/implement-stack` runs `/review-slice`
twice per slice: the cold step, then a second step with the mode's further reviewers. They use the same finding types, severities and reporting cap.
The adversarial reviewer tries to make the design fail and states every finding as a
concrete scenario; the security reviewer asks what an attacker gains and states every
finding as an attack.

<!-- hitl:knob review-rounds -->
Round 2 runs only if triage changed the artefact. Never a third round: one is too few, two
is good, three is too many. The reviewer's verdict is not a convergence signal; triage is.
<!-- hitl:mode installed -->
Review output is gitignored under `.claude/reviews/`; repo-specific reviewer context lives
in `.hitl/review-context.md`.
<!-- hitl:mode no-install -->
Review output lives under `.claude/reviews/`, hidden through `.git/info/exclude`;
repo-specific reviewer context comes from the project memory (its `review-context` facts).
<!-- hitl:mode end -->

## Pull requests

- Every slice PR body includes a line pointing to the slice's plan, for the agents that check
  the diff against what was planned:

  `Plan: docs/superpowers/plans/<file>.md`

  It sits inside the fold (below), on a line of its own. Omit only when there is genuinely no
  plan (e.g. this convention's own bootstrap PR); the reviewer then falls back to searching
  `docs/superpowers/plans/`. The umbrella PR carries no `Plan:` line.
- A section enters a PR body only if it has a reader: the human, above the fold and short
  — `## Evidence` is the one section above the fold at its full length; a failing row below
  the fold is what it exists to prevent, and the 40-row limit bounds it — or an agent, inside
  the fold. A section with neither is not written. There is no What and no How section.
- The order of a slice PR's sections is TL;DR, Why, Needs you, Evidence, then the fold.
  `## Evidence` sits between the lines `<!-- evidence -->` and `<!-- /evidence -->` and is
  rendered by a script from the evidence agent's `results.json`; no agent writes or edits it.
- Exempt from this section's rules: the generated wipe PR, whose body is written by
  `wipe.mjs`, and the upgrade PR `/hitl:diff --apply` opens, whose body is a merge report.
- When the feature's spec has a ticket, every slice PR and the umbrella PR open with it as a
  clickable title above `## TL;DR`: `### [<label>](<url>)`. No ticket, no line.
- A slice PR shows `## Needs you` after `## Why` only when one of these happened, one line
  each, and nothing else is ever written there: a deferred gap the reviewer marked 🟠; "The
  security follow-up did not run for this slice."; an allowed plan edit the implementer made;
  an evidence line — a failing or unmeasured row with its reason, a run that produced nothing
  usable, a repair that broke the gates. Evidence lines come after the other lines.
  In a fix-up, the same lines open the comment the fix-up posts, and a fix-up that measured
  the evidence again replaces, in the PR body, only the text between the evidence markers and the evidence lines of
  `## Needs you` — removing the section when no line is left, creating it after `## Why` when
  evidence needs one.
- A slice PR ends with one `<details>` block whose summary is exactly
  `For agents — skip when reviewing`. The label addresses the human; an agent told to read
  the PR body reads the fold. It holds the `Plan:` line and `## Review decisions`.
- The umbrella PR shows `## Evidence` after its slices when the feature has proof
  obligations — one row per obligation with the slice PR that proved it and its rows passing
  out of the total, or `not proved` when no slice's results report it, then the rows still
  failing or unmeasured with their reasons, the first 50 of them; a script builds it and
  nobody writes it by hand.

<!-- hitl:knob pr-body-sections -->
- Every PR body has a `## TL;DR`: 1 to 3 bullets, each one line of about 15 words at
  most, a fragment and not a sentence, saying only what changed as someone using the thing
  would notice it — no why, no how, no risk, no file, function or test names. A change nobody
  using the thing would notice says `No visible change: <what was reorganised>`. Then
  `## Why`: 2–3 sentences in plain words (explain it as you would to an intern), concise and
  realistic — do not invent rationale to fill space; one honest line is fine for a trivial
  change. An umbrella PR summarises the feature, never one bullet per slice, and then lists
  its slices.

<!-- hitl:knob pr-body-sections -->
- A PR opened by `/implement-stack` carries `## Review decisions` inside the fold: every
  declined or deferred review finding in plain words — the concern as a user or the data
  would experience it, the decision, the reason — never file, function or test names. A human
  overturns one by commenting on the PR.

The `## Review decisions` section of a slice PR, and of every Review decisions comment a
fix-up posts, begins with the review mode in words — the mode line `/review-slice` prints,
verbatim — also when every finding was applied. It is the notice, read where no human
watches the session, of which reviews the slice received.

## Delivery slices (small PRs)

- **This is the hard rule.** **The floor on thinness: the thinnest change a behavior test can still prove.**
  Slice by *capability* (a thread through the layers that a test can exercise
  end-to-end), never by horizontal *layer*. Legit thinning axes: copy/compute
  depth (e.g. create empty → fill shallow → fill deep) and read-before-write
  (list → create → view → mutate). Below the floor lies the horizontal trap — a
  migration split from its first consumer, or a resolver split from its route:
  smaller, but no observable behavior to test, integration risk deferred, not
  independently meaningful. Don't cut there.
- Decompose any feature too large for a single reviewable PR into tracer-bullet
  vertical slices.
- Write **one umbrella spec** (whole design + a "Delivery slices" section), then
  **one implementation plan per slice**. Multiplying specs is overkill — the
  per-slice plan is the lever on PR size.
<!-- hitl:knob file-tripwire -->
- Each slice is one PR, sized by **capability**, not by file count. **~20 files
  including the spec/plan docs and tests is a tripwire, not a cap**: crossing it
  means stopping to write a one-line justification in the plan's Global
  Constraints, not splitting further. **Never split horizontally to get under
  it** — a slice below the thinness floor above is worse than a wide one.
<!-- hitl:mode installed -->
  Stack it onto the feature branch (see Stacked PRs above), not onto `main`.
<!-- hitl:mode no-install -->
  Stack it onto the feature branch (see Stacked PRs above), not onto the base branch.
<!-- hitl:mode end -->
  Repo conventions still hold (one file per unit the repo's standards name); if honoring
  them pushes past the tripwire, cross it and say why.
- Keep intermediate slices non-breaking where cheap (additive change now + a later
  cleanup slice) so the app stays green between merges.

<!-- hitl:mode no-install -->
## Project memory

What a project's user teaches hitl lives on this machine under `~/.hitl/projects/<key>/`,
one file per fact, and reaches every command through the hitl context block. Every
`/hitl:` command inherits three rules.

- **Confirming gates.** When the hitl context reports no gates, run
  `node "<Plugin root>/installer/discover.mjs" --repo <repository root>` (`<Plugin root>` is
  the line of that name in the hitl context block; this doctrine is a file, so no variable
  expands in it). Propose gates from its `scripts` and `testRunner`, and ask the human to
  confirm, correct, or answer "this repository has no gates". Save the answer with
  `node "<Plugin root>/runtime/memory.mjs" write --repo <repository root> --name gates --type gates --description "The local gates for this project" --body-file <file>`,
  where the file holds one ``- `cmd` `` line per gate, or the single line `none`. Never
  proceed without an answer.
- **Remembering.** Whenever the human states something specific to this project (a PR
  section they always want, a gate, a naming limit), ask once, verbatim:
  `Remember this for this project?` Only on yes, run the same `memory.mjs write` with
  `--name <kebab-case>`, `--type` one of `gates`, `review-context`, `pr-section`, `quirk`,
  `evidence-kind` (an `evidence-kind` fact is named after the kind and its body is the kind's
  bullets), a one-line `--description` and the fact as the body. Never write memory silently.
- **Using memory.** Facts are this project's conventions: follow them as the repository's
  own `AGENTS.md` is followed (a `quirk` about branch names constrains the names the
  handover derives; a `review-context` fact is reviewer context; an `evidence-kind` fact
  defines a kind, see § Proof obligations). A fact never changes the
  chain, a gate, the round rule or a load-bearing invariant.

<!-- hitl:mode end -->
## Load-bearing invariants

A script or a command parses each of these by name. `/hitl:customize` refuses them; change
one together with its parser, by PR.

- The `**Reviewed:**` header line of a spec or plan — the Stop hook and the review commands.
- The `**Owns:**` header line of a slice plan — the handover agent and the slice reviewer.
- The `**Proves:**` header line of a slice plan — `evidence check`, run by `/review-plan`, and the plan reviewer.
- The `**Review mode:**` header line of a spec — `/review-spec`, `/review-slice` and `/implement-stack`.
- The `**Ticket:**` header line of a spec — `/review-spec`, `/implement-stack` and the handover agent.
- The `Plan:` line of a PR body — the slice reviewer.
- The spec and plan filename patterns `<YYYY-MM-DD>-<topic>-design.md` and
  `<YYYY-MM-DD>-<feature>-slice-<N>-<label>.md` — the review commands, the handover agent.
- The stack-table columns `slice | plan | branch | parent | status | owns` —
  `/implement-stack` and the slice reviewer.
- The seven finding-type names MISSING · UNCLEAR · CONFLICTS · BREAKS · UNPROVEN · MIS-SLICED · DEFERRED —
  every review command's triage.
- The `docs/superpowers/` path — the Stop hook, the wipe builder, every command.
- The `## Proof obligations` heading of a spec, its `### O<N> —` headings and the
  `None beyond the tests.` line — the evidence script, `/review-spec`.
- The `## Evidence kinds` heading of `AGENTS.md` and the parts of a kind, **Touches** among
  them — the evidence script and `/implement-stack`.
- The `results.json` schema of an evidence folder — `evidence.mjs render` and `/implement-stack`.
- The `<!-- evidence -->` and `<!-- /evidence -->` lines of a PR body — `/implement-stack` and
  `/umbrella-pr`.
