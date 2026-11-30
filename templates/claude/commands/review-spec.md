---
description: Review the current feature's design spec with a cold spec-reviewer subagent — and, in elaborate mode, an adversarial reviewer; in complete mode, a security reviewer too — then triage the findings with the human.
---

Run the spec review loop for the current feature's umbrella spec.

<!-- hitl:mode no-install -->
## Before anything: the hitl context

```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/context.mjs" --repo "$PWD" --plugin-root "${CLAUDE_PLUGIN_ROOT}" --require no-install,gates --format brief
```

- Exit 3 with `refused: "installed"` → print exactly the line below and stop:

  ```
  hitl is installed in this repository — run this repository's own review-spec command (no hitl: prefix) instead.
  ```

- Exit 3 with `refused: "no-gates"` → print `This project has no confirmed gates on this machine — confirm them now.`,
  read the doctrine (`${CLAUDE_PLUGIN_ROOT}/doctrine/HITL.md`), run its § Project memory,
  *Confirming gates*, then run this step again.
- Exit 2 → print its `error` and stop.
- Exit 0 → keep the printed `## hitl context (no-install)` block: it is appended, verbatim,
  to every agent brief in this command. Read the file on the "Doctrine:" line in full unless this session already has; it governs this command.

<!-- hitl:mode end -->
## 0. Resolve the spec

The spec is the newest `docs/superpowers/specs/*-design.md` on this branch. If the human
<!-- hitl:mode installed -->
named a path in the invocation, use that path instead. **A path under `.claude/fixtures/`
is a dry run: copy the file to `.claude/fixtures/scratch/` and review the copy — fold into
the copy, commit nothing (skip step 4's commit), and delete the copy when the loop ends. The
committed fixture is never modified.** If more than one spec is plausible, ask which. Set:
<!-- hitl:mode no-install -->
named a path in the invocation, use that path instead. If more than one spec is plausible,
ask which. Set:
<!-- hitl:mode end -->

```bash
SPEC=docs/superpowers/specs/<file>.md
TOPIC=$(basename "$SPEC" .md | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//; s/-design$//')
```

### Mode

The spec's `**Review mode:**` header line says how it is reviewed: `simple` (the cold rounds
below), `elaborate` (one cold round, then an adversarial round) or `complete` (one cold round,
then an adversarial and security round). Read it:

<!-- hitl:mode installed -->
```bash
scripts/hitl/review-mode.sh "$SPEC"
```
<!-- hitl:mode no-install -->
```bash
"${CLAUDE_PLUGIN_ROOT}/runtime/review-mode.sh" "$SPEC"
```
<!-- hitl:mode end -->

- Exit 2 → print its message, review nothing, and stop. The human fixes the line.
- `complete`, `elaborate` or `simple` → that is the mode.
- `absent` → the mode is `simple` and nothing is asked, **unless** no `**Reviewed:** round`
  is recorded in the spec header and this is not a dry run. Then ask the human once,
  "simple, elaborate or complete?", with these three lines:
  - simple: two cold rounds, as always;
  - elaborate: one cold round, then an adversarial review of the spec, and the same on every slice's code — one more reviewer run and one more fix per slice;
  - complete: one cold round, then an adversarial and a security review of the spec, and the same again on every slice's code — about three more reviewer runs per gate.

  Write `**Review mode:** <answer>` in the spec's header block (between the `#` title and
  the first `##`) and commit it alone:

  ```bash
  git commit -m "docs(spec): record review mode" -- "$SPEC"
  ```

  No other case sets or changes the line: the human edits it by hand, in a commit.

The mode line, one per mode, exactly:

- `Review mode: simple — cold review only.`
- `Review mode: elaborate — cold review, then an adversarial review. No security review.`
- `Review mode: complete — cold review, then an adversarial and a security review.`

Print the mode line once per run, as soon as the mode is known: after the answer to the one-time question has been written and committed, when one was asked; on a dry run; and before the "two rounds have run" stop. On the script's exit 2, print its message instead.

### Ticket

The spec's `**Ticket:**` header line links the feature's ticket: `none`, or one Markdown link
`[<label>](<url>)`. Read it:

<!-- hitl:mode installed -->
```bash
scripts/hitl/ticket.sh "$SPEC"
```
<!-- hitl:mode no-install -->
```bash
"${CLAUDE_PLUGIN_ROOT}/runtime/ticket.sh" "$SPEC"
```
<!-- hitl:mode end -->

- Exit 2 → print its message, review nothing, and stop. The human fixes the line.
- A link, or `none` with a `**Ticket:**` line in the header → nothing to do.
- `none` with no `**Ticket:**` line → nothing is asked, **unless** no `**Reviewed:** round` is
  recorded in the spec header and this is not a dry run. Then, whether or not the spec has a
  `**Review mode:**` line: if the human already gave a ticket link in this session, use it and
  ask nothing; otherwise ask once, "Is there a ticket for this? Paste its link — and its
  title, if you want it shown — or say none."

  Build the line from the answer. Never fetch anything from the tracker.
  - `none` → `**Ticket:** none`.
  - The key is the last part of the URL's path shaped like `PROJ-123`: capital letters and
    digits, a dash, digits; case matters.
  - A URL and a title → the label is `<KEY>: <title>` when there is a key, else the title.
    A bare URL → the label is the key, else the URL itself.
  - In a title, `[` and `]` are written as `(` and `)`; `@` and backticks are dropped.
  - The URL must start `http://` or `https://` and hold no space and no `)`. If it does not,
    or the answer is neither a link nor none, say why and ask again on the spot: it is the
    same question, not a second one. Write nothing until the answer is usable.

  Write `**Ticket:** <value>` in the spec's header block (between the `#` title and the first
  `##`) and run the script again. If it refuses the line, remove the line, commit nothing,
  say why and ask again. Otherwise commit it alone:

  ```bash
  git commit -m "docs(spec): record ticket" -- "$SPEC"
  ```

  No other case sets or changes the line: the human edits it by hand, in a commit.

### Proof obligations

A script reads the spec's `## Proof obligations` section, so that nothing downstream depends
on an agent's reading of it. Run it on `$SPEC` and on every other
`docs/superpowers/specs/*-design.md` in the working tree, since obligation ids are unique
across all of them:

<!-- hitl:mode installed -->
```bash
node scripts/hitl/evidence.mjs list --kinds-file AGENTS.md "$SPEC" <every other docs/superpowers/specs/*-design.md in the working tree>
```

On a dry run the copy is the only spec passed.
<!-- hitl:mode no-install -->
```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" list --kinds-dir "<Memory>" "$SPEC" <every other docs/superpowers/specs/*-design.md in the working tree>
```

`<Memory>` is the `Memory:` line of the hitl context block.
<!-- hitl:mode end -->

- Exit 0 → nothing to triage from the script.
- Exit 2 → A refusal does not stop the review. Keep every stderr line for step 3.
- Any other exit (a crash, a missing script) → a stop, never a pass: print it, review nothing,
  commit nothing and hand nothing over.

This section only defines the check; it runs where it is called. § 1 and § 1E each open with
it, so it runs once at the start of every round, before the reviewer is spawned. It also runs
before the "two rounds have run" stop below, whose message then lists the refusal lines it
printed. The lines kept are those of the latest run; each run replaces the previous run's.
The reviewers' briefs do not change: nothing about the script's output is passed to them.

In elaborate and complete mode, before applying the count below: the limit is two recorded rounds, whatever that count has been tuned to. Count the recorded rounds as the next paragraph describes, ignoring its limit. If two are recorded, stop, and add to the stop message: "this command cannot tell whether round 2 was a second cold round or this mode's own round; if the mode line was changed after two cold rounds, the adversarial round did not run, and nothing is rerun."

<!-- hitl:knob review-rounds -->
Count existing `**Reviewed:** round N` entries in the spec header, ignoring any marked
`failed` — a failed attempt does not consume a round. The next round is N+1. If N is
already 2, stop: "two rounds have run; no third round", and hand back per step 6.

The round that runs follows the mode line as it reads now: with no round recorded, § 1 in
every mode; with round 1 recorded, elaborate or complete → § 1E; simple → § 1.

## 1. Run the reviewer (cold)

First run § 0's *Proof obligations* check.

```bash
mkdir -p .claude/reviews
OUT=.claude/reviews/$(date +%Y-%m-%d-%H%M%S)-$TOPIC-spec.md
```

<!-- hitl:mode installed -->
Spawn the `spec-reviewer` agent with this brief and nothing else — no summary of the spec,
no hints, no mention of earlier rounds:

> Review the spec at `<SPEC>`. Write your review to `<OUT>`. Reply with at most three lines.
<!-- hitl:mode no-install -->
Spawn the `spec-reviewer` agent with this brief, the hitl context block, and nothing else —
no summary of the spec, no hints, no mention of earlier rounds:

> Review the spec at `<SPEC>`. Write your review to `<OUT>`. Reply with at most three lines.

followed by the hitl context block, verbatim.
<!-- hitl:mode end -->

## 1E. Round 2 — adversarial, and security in complete mode

First run § 0's *Proof obligations* check.

Only in elaborate or complete mode, with round 1 recorded. The output paths share one stamp;
`ADV` is set in both modes, `SEC` and `FUP` only in complete mode:

```bash
mkdir -p .claude/reviews
STAMP=$(date +%Y-%m-%d-%H%M%S)
ADV=.claude/reviews/$STAMP-$TOPIC-spec-adversarial.md
# complete mode only:
SEC=.claude/reviews/$STAMP-$TOPIC-spec-security.md
FUP=.claude/reviews/$STAMP-$TOPIC-spec-security-followup.md
```

<!-- hitl:mode installed -->
In elaborate mode, spawn the `adversarial-reviewer` agent alone, with its brief below and nothing else — nothing about round 1, no summary of the spec:

> Adversarial review of the spec at `<SPEC>`. Write your review to `<ADV>`. Reply with at most three lines.

In complete mode, in ONE message, spawn the `adversarial-reviewer` agent with its brief above
and the `security-reviewer` agent with the brief below, each with nothing else — nothing about
round 1, nothing about each other, no summary of the spec:

> Security review of the spec at `<SPEC>`. Write your review to `<SEC>`. Reply with at most three lines.

When both have returned, spawn the `security-reviewer` agent again with this brief and
nothing else:

> Security follow-up on the spec at `<SPEC>`. Adversarial review: `<ADV>`. Write your review to `<FUP>`. Reply with at most three lines.
<!-- hitl:mode no-install -->
In elaborate mode, spawn the `adversarial-reviewer` agent alone, with its brief below and nothing else but the hitl context block — nothing about round 1, no summary of the spec:

> Adversarial review of the spec at `<SPEC>`. Write your review to `<ADV>`. Reply with at most three lines.

followed by the hitl context block, verbatim.

In complete mode, in ONE message, spawn the `adversarial-reviewer` agent with its brief above
and the `security-reviewer` agent with the brief below, each with the hitl context block and
nothing else — nothing about round 1, nothing about each other, no summary of the spec:

> Security review of the spec at `<SPEC>`. Write your review to `<SEC>`. Reply with at most three lines.

each brief followed by the hitl context block, verbatim. When both have returned, spawn the
`security-reviewer` agent again with this brief, followed by the hitl context block,
verbatim, and nothing else:

> Security follow-up on the spec at `<SPEC>`. Adversarial review: `<ADV>`. Write your review to `<FUP>`. Reply with at most three lines.
<!-- hitl:mode end -->

## 2. Record the round in the spec header — before triage

After § 1, if `<OUT>` exists and contains a `| Verdict |` row, add to the spec's header
block (the lines between the `#` title and the first `##`), creating the line if absent:

```
**Reviewed:** round <N+1> (<YYYY-MM-DD>).
```

(Append ` · round 2 (<date>)` to an existing line for the second round.)

If the agent failed or the file is missing or has no verdict row, write instead:

```
**Reviewed:** round <N+1> failed (<YYYY-MM-DD>) — <one-line reason>.
```

and tell the human; they decide whether to rerun. A failed attempt does not consume a round:
step 0 ignores a `failed` entry when counting, so a rerun carries the same round number.
Do not continue to triage. Print the kept refusal lines of the proof obligations check to the
human with the failure.

After § 1E in elaborate mode, append ` · round 2 (<YYYY-MM-DD>)` only if `<ADV>` exists and
contains a `| Verdict |` row. Otherwise write
`round 2 failed (<YYYY-MM-DD>) — adversarial reviewer, <why>`, tell the human, and do not
continue to triage; a rerun runs § 1E again.

After § 1E in complete mode, append ` · round 2 (<YYYY-MM-DD>)` only if `<ADV>` and `<SEC>`
each exist and contain a `| Verdict |` row. Otherwise write `round 2 failed (<YYYY-MM-DD>) — <which
reviewer, why>`, tell the human, and do not continue to triage; a rerun runs all of § 1E
again. A follow-up file `<FUP>` that is missing or has no verdict row does not fail the
round: carry on, and say "the security follow-up did not run" in step 6. A follow-up that
says `_No findings._` is a success.

Why before triage: the Stop hook refuses to end the turn while a spec has no Reviewed line,
and triage may need to stop and ask the human.

## 3. Triage — you decide the verdict, the reviewer never does

After § 1, read `<OUT>`. For every table finding and every "Also noticed" line, assign ONE verdict:

- **YOUR CALL** — a design decision. Ask the human, ONE finding at a time, with your
  recommendation. Never fold a design decision in without the answer.
- **APPLY** — one sensible edit. Make it.
- **DECLINE: wrong** — the claim did not survive verification. Verify against the code
  before saying so.
- **DECLINE: out of scope** — real, but not this spec's goal. Capture it as a ticket line
  in your report; do not grow the spec.
- **DECLINE: wrong gate** — plan- or code-level. Record it in the spec's Decisions section
  as *forwarded to the plan gate: <item>*; `/review-plan` passes forwarded items to its
  reviewer's brief.
- **DECLINE: not worth it** — accurate but heavier than the whole change deserves.

The refusal lines kept from § 0's *Proof obligations* check enter the table too: one row per
refusal line, 🔴 MISSING, Location `§Proof obligations`, the line's reason as the finding
(where the table has a `Lens` column, its value is `script`). A reviewer finding that says the
same is merged into that row. Its verdict is APPLY or YOUR CALL, never a DECLINE. APPLY when
one sensible edit fixes it (a heading out of form, an id to renumber); YOUR CALL otherwise, and
the human answers in one of two ways: fix the obligation now, or replace the section with
`None beyond the tests.` and one sentence saying why. A refusal line that names another spec
on the branch — one of the other `docs/superpowers/specs/*-design.md` files passed to the
script, such as a leftover spec without the section — is a row on that file, not on `$SPEC`:
its Location is `<that spec's path> §Proof obligations`, and its verdict is APPLY there (fix
that spec in the same fold, in the same commit) or YOUR CALL when no one edit fixes it, as for
any other row. It is never out of the call and never a DECLINE: every spec on the branch is
part of the set the script reads, and ids are unique across all of them.

Present the triage as one table (`# · Sev · Type · Finding · Verdict`) first, then walk the
YOUR CALL items one at a time. Judge each finding on accuracy, scope, altitude and
proportionality; the reviewer is built to return findings and will wander.

After § 1E in complete mode, triage `<ADV>`, `<SEC>` and `<FUP>` as one list; the refusal
rows of the proof obligations check, from § 1E's run, join that list as above. The table
gains a `Lens` column (`# · Sev · Type · Lens · Finding · Verdict`), whose value is
`adversarial`, `security` or `chained` (the follow-up). The same problem raised from two
lenses is one row naming both.

After § 1E in elaborate mode, triage `<ADV>` alone — the only review file; the refusal rows of the proof obligations check, from § 1E's run, join its table as above. In elaborate mode the table has no `Lens` column.

## 4. Fold in and record

Apply every APPLY and every YOUR CALL answered with a change. Write every decline into the
spec's `## Decisions and declined alternatives` section (create it if absent), one line
each, so a re-raise is a fast no.

Before the commit, run § 0's *Proof obligations* check again. While it still refuses, the
remaining lines are the same question, asked again on the spot, not a new round. Commit only
when the script exits 0. The commit stages `$SPEC` and every other spec file the fold edited (a
refusal row on another spec on the branch, see § 3), so the branch as committed passes the check.

```bash
git add "$SPEC" <every other spec file the fold edited> && git commit -m "docs(spec): fold in spec review round <N+1>"
```

## 5. Round rule

<!-- hitl:knob review-rounds -->
One is too few, two is good, three is too many:
- If this was round 1 AND the spec changed in step 4 → go to step 1 for round 2.
- If this was round 1 and nothing changed → stop.
- If this was round 2 → stop. Never a third round: findings are non-deterministic across
  runs, so the reviewer's verdict and recommendation are not convergence signals; triage is.
- If round 2 ended with a blocker you accepted and could not resolve → stop and say so.
  Nothing downstream runs until the human resolves it.

Elaborate and complete mode replace the rule above. Round 2 always runs in elaborate and complete mode, whether or not round 1 changed the spec. After round 1 → § 1E. After round 2 → stop; never a third round. A round-2 blocker you accepted and could not resolve stops everything downstream, as above.

## 6. Hand back

End with: the rounds run, the counts folded in and declined, any forwarded items, and
"Spec ready for your approval — say go and I will invoke the writing-plans skill." — only
after the proof obligations check's last run exited 0. Then stop.
