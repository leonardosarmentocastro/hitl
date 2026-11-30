---
description: Review ALL slice plans of the current feature as one batch with a cold plan-reviewer subagent, then triage with the human. Bubble-up spec gaps to the spec.
---

Run the plan review loop for the current feature's slice plans.

<!-- hitl:mode no-install -->
## Before anything: the hitl context

```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/context.mjs" --repo "$PWD" --plugin-root "${CLAUDE_PLUGIN_ROOT}" --require no-install,gates --format brief
```

- Exit 3 with `refused: "installed"` → print exactly the line below and stop:

  ```
  hitl is installed in this repository — run this repository's own review-plan command (no hitl: prefix) instead.
  ```

- Exit 3 with `refused: "no-gates"` → print `This project has no confirmed gates on this machine — confirm them now.`,
  read the doctrine (`${CLAUDE_PLUGIN_ROOT}/doctrine/HITL.md`), run its § Project memory,
  *Confirming gates*, then run this step again.
- Exit 2 → print its `error` and stop.
- Exit 0 → keep the printed `## hitl context (no-install)` block: it is appended, verbatim,
  to every agent brief in this command. Read the file on the "Doctrine:" line in full unless this session already has; it governs this command.

<!-- hitl:mode end -->
## 0. Resolve the set

The feature key is the `<feature>` segment of the plan filenames
`docs/superpowers/plans/<YYYY-MM-DD>-<feature>-slice-<N>-<label>.md` on this branch. If two
<!-- hitl:mode installed -->
keys are present, ask which, and which spec(s) are that key's umbrella: `SPECS` is then
only the spec(s) the human names for the chosen key, never every spec on the branch, since
another feature's obligations would read as unproved. If the human named an explicit set (a spec path and a plan
glob), use that set instead. **A set under `.claude/fixtures/` is a dry run: copy the plans
and the spec to `.claude/fixtures/scratch/` and review the copy — fold into the copy, commit
nothing, and delete the copy when the loop ends. The committed fixtures are never
modified.** Then:
<!-- hitl:mode no-install -->
keys are present, ask which, and which spec(s) are that key's umbrella: `SPECS` is then
only the spec(s) the human names for the chosen key, never every spec on the branch, since
another feature's obligations would read as unproved. If the human named an explicit set (a spec path and a plan
glob), use that set instead. Then:
<!-- hitl:mode end -->

```bash
FEATURE=<feature>
# order by <N>: hyphenated feature keys make field-based sort unreliable
PLANS=$(ls docs/superpowers/plans/*-"$FEATURE"-slice-*.md | sed -E 's/.*-slice-([0-9]+)-.*/\1 &/' | sort -n | cut -d' ' -f2)
SPECS=$(ls docs/superpowers/specs/*-design.md)   # every spec on the branch is the umbrella set: a resume round adds its own
```

<!-- hitl:knob review-rounds -->
Count `**Reviewed:** round N` entries in the FIRST plan's header, ignoring any marked
`failed` — a failed attempt does not consume a round, so a rerun carries the same round
number. The next round is N+1. If N is 2, stop: "two rounds have run; no third round" →
step 5.

Collect forwarded items: lines in the spec's `## Decisions and declined alternatives`
beginning `- **Forwarded to the plan gate**` or containing `forwarded to the plan gate`.

## 1. Run the reviewer (cold)

```bash
mkdir -p .claude/reviews
OUT=.claude/reviews/$(date +%Y-%m-%d-%H%M%S)-$FEATURE-plan.md
```

Check the proof-obligation assignment first, on every round: a script reads the
`## Proof obligations` section of every spec in `$SPECS` and the `**Proves:**` line of every
plan's header block in `$PLANS`, so that nothing downstream depends on an agent's reading of
them. In a fixture dry run `$SPECS` and `$PLANS` are the scratch copies' paths. Every run of
the check — § 1, § 4 and § 6 — first recomputes `$SPECS` and `$PLANS` with step 0's commands
(in a fixture dry run, the scratch copies' current paths), so a plan added, merged or renamed
during triage is read.

<!-- hitl:mode installed -->
```bash
node scripts/hitl/evidence.mjs check --specs $SPECS --plans $PLANS
```
<!-- hitl:mode no-install -->
```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" check --specs $SPECS --plans $PLANS
```
<!-- hitl:mode end -->

- Exit 0 → keep its stdout (one line per plan: the plan and the ids it proves, or `none`).
- Exit 2 → A refusal does not stop the review. Keep every stderr line for step 3; the
  reviewer still runs.
- Any exit other than 0 or 2 (a crash, a missing script) is a stop, never a pass: report it,
  and commit nothing and hand nothing over. This holds for every run of the check, and of
  § 4's `evidence list` call.

The lines kept are those of the latest run; each run replaces the previous run's.

<!-- hitl:mode installed -->
Spawn `plan-reviewer` with this brief and nothing else:

> Review the plans of feature `<FEATURE>`: <one plan path per line>. Umbrella spec(s):
> <paths>. Write your review to `<OUT>`. Forwarded from the spec gate: <the items, or
> "none">. Proof-obligation check: <the script's output lines, or its refusal lines>. Reply
> with at most three lines.
<!-- hitl:mode no-install -->
Spawn `plan-reviewer` with this brief, the hitl context block, and nothing else:

> Review the plans of feature `<FEATURE>`: <one plan path per line>. Umbrella spec(s):
> <paths>. Write your review to `<OUT>`. Forwarded from the spec gate: <the items, or
> "none">. Proof-obligation check: <the script's output lines, or its refusal lines>. Reply
> with at most three lines.

followed by the hitl context block, verbatim.
<!-- hitl:mode end -->

## 2. Record the round in every plan — before triage

If `<OUT>` has a `| Verdict |` row, add `**Reviewed:** round <N+1> (<date>).` to the header
block of EVERY plan in the set — the lines between the `#` title and the first `##` heading,
which is the only place the Stop hook reads — appending ` · round 2 (<date>)` on the second
round. If the
reviewer failed, write `**Reviewed:** round <N+1> failed (<date>) — <reason>.` in each,
tell the human, and stop.

## 3. Triage

Same six verdicts as `/review-spec` (YOUR CALL · APPLY · DECLINE: wrong / out of scope /
wrong gate / not worth it), one table first, YOUR CALL items one at a time.

**Bubble-up.** A finding whose block starts "SPEC GAP:", or that you judge to be a spec gap,
is fixed in the SPEC, not only in the plan: apply the edit to the spec, add a line to the
spec's Decisions section — `- **Bubbled up from plan review (round <N+1>)** — <what changed
and why>` — and do NOT reopen `/review-spec`. If it is a design decision it is YOUR CALL and
the human answers it here.

**Script refusals.** The refusal lines kept from § 1's proof-obligation check enter the table
too: one row per refusal line, 🔴, Location the plan's `**Proves:**` line
(`§Proof obligations` for a line naming a spec; the spec's `§Proof obligations O<N>` for a
line naming only an id), the line's reason as the finding. A reviewer
finding that says the same is merged into that row. Type MISSING for "no plan proves it" and for a
plan without the line; CONFLICTS for any other line naming a plan or an id. A line naming a
spec is a spec gap and follows **Bubble-up**. Its verdict is APPLY or YOUR CALL, never a
DECLINE. Fixing the `**Proves:**` lines (or the spec) is the only way out. A refusal line that
names no plan, id or obligation (the usage line, an unknown subcommand, `cannot be read`) is a
🔴 BREAKS row whose Location is the command's own check call; it stops the handover like any
other. The refusal lines of § 4's `evidence list` call enter the table the same way: each
names a spec's obligation, so it is a spec gap and follows **Bubble-up**.

**Wrong gate** items are recorded in the plan's `## Review decisions` section (create at the
end of the plan) as *forwarded to the code gate: <item>*.

**A plan created during triage** (a YOUR CALL answered "add a slice") gets
`**Reviewed:** round <N+1> (<date>).` in its header the moment it is written, so the Stop hook
does not refuse the next turn-end; round 2 reviews it with the rest.

## 4. Fold in and record

Apply every APPLY and answered YOUR CALL. Record declines in each affected plan's
`## Review decisions`.

Before the commit, run § 1's proof-obligation check again. While it still refuses, the
remaining lines are the same question, asked again on the spot, not a new round. Commit only
when the script exits 0. The one exception: a line the human cannot settle now is recorded as
an accepted, unresolved blocker; commit the fold-in, then stop as § 5 says — § 6 still refuses
the handover while the script refuses.

When the fold-in edited a spec's `## Proof obligations` section, § 4's re-check and § 6's
check also run the spec gate's `evidence list` call on `$SPECS`, with its kinds source, since
`check` does not read kinds or missing parts:

<!-- hitl:mode installed -->
```bash
node scripts/hitl/evidence.mjs list --kinds-file AGENTS.md $SPECS
```
<!-- hitl:mode no-install -->
```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" list --kinds-dir "<Memory>" $SPECS
```

`<Memory>` is the `Memory:` line of the hitl context block.
<!-- hitl:mode end -->

Its refusals are treated like the check's: one 🔴 row each, APPLY or YOUR CALL, no commit and
no handover while it refuses.

Commit:

```bash
git add docs/superpowers && git commit -m "docs(plan): fold in plan review round <N+1>"
```

## 5. Round rule

<!-- hitl:knob review-rounds -->
One is too few, two is good, three is too many:
- Round 1 AND at least one PLAN file changed in step 4 → step 1 for round 2. A round that
  changed only the spec (bubble-up) does not count as a plan change.
- Round 1 and no plan changed → stop.
- Round 2 → stop. Never a third round.
- Round 2 ended with an accepted, unresolved blocker → stop and say so; nothing downstream
  runs until the human resolves it.

## 6. Hand back

First, before the handover, run § 1's proof-obligation check once more:

<!-- hitl:mode installed -->
```bash
node scripts/hitl/evidence.mjs check --specs $SPECS --plans $PLANS
```
<!-- hitl:mode no-install -->
```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" check --specs $SPECS --plans $PLANS
```
<!-- hitl:mode end -->

Run the `evidence list` call of § 4 with it when the fold-in edited a spec's
`## Proof obligations` section. Exit 2 from either → print its lines and treat them as an
accepted, unresolved blocker: do not run the handover; stop and say the human must resolve it.
Any other exit than 0 or 2 → a stop, never a pass: print it and do not run the handover. In a
fixture dry run the call takes the scratch copies' paths.

Report rounds, counts, bubbled-up items and forwarded items. If the loop converged with no
accepted, unresolved blocker, run the handover now: mode `start` only if no `*-slice-*` branch
of this feature exists locally or on the remote AND no pull request exists for any such
branch (the agent decides `start` from slice status, and a merged slice whose branch was
<!-- hitl:mode installed -->
deleted still forbids it), otherwise `resume`; spawn the `handover` agent
exactly as `/handover` does (same brief, same launch line — relative `cd` when this session is in a linked worktree) and relay its reply. Print the launch line on its own line, with the `cd` path made absolute as `/handover` step 4 does. The session's
work is done — say so and stop. Starting the implementation session is the human's approval
of the plans.
<!-- hitl:mode no-install -->
deleted still forbids it), otherwise `resume`. If the hitl context block says
`Worktree: none`, print exactly `No hitl session is registered for this worktree — start with /hitl:brainstorming.` and stop.
Otherwise spawn the `handover` agent exactly as `/handover` does: the same brief with the
hitl context block appended, and the launch line — exactly, with `<topic>` the worktree's
folder name:
``Launch: `cd .claude/worktrees/<topic> && claude --model opus` then `/implement-stack docs/superpowers/handover/<feature>.md` ``.
Relay its reply. Print the launch line on its own line, with the `cd` path made absolute as
`/handover` step 4 does. When the block's `Host:` is neither `github` nor `gitlab`, print after the launch line, exactly:
`/implement-stack will refuse: No PR backend for this repository's host (<host>): hitl opens PRs on GitHub and GitLab. A self-hosted GitLab needs GITLAB_URL set to its address. Implement from the handover by hand.`
The session's work is done — say so and stop. Starting the implementation session is the
human's approval of the plans.
<!-- hitl:mode end -->
