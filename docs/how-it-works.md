# How hitl works

## TL;DR

- You design a feature with an agent; it writes a short spec and you approve it.
- Reviewers that never saw your conversation check the spec, the plans and every slice.
- The feature lands as small stacked PRs, each built test-first.
- You decide the design questions; the agents settle the code-level ones and write them down.
- Each feature is reviewed in one of three modes: simple, elaborate or complete.

<p align="center">
  <img src="../.github/art/how-it-works.svg" width="100%" alt="How hitl works, in four acts. Act 1, the interview: the agent asks, you answer, notes are taken, and a second agent types the notes into the spec. Act 2, the review: you pick how hard the spec is reviewed (simple, elaborate or complete), and reviewers who never saw the interview fill a table of findings by severity. Act 3, the verdict: the agent sorts the findings into apply, decline and your call, asks you about the last, amends the spec for up to two rounds, you approve, the work becomes small numbered slices, and a handover letter is written. Act 4, the build: in a new session each slice goes through implementer, reviewer, fixer and evidence and becomes one PR; an umbrella PR collects them and you review it." />
</p>

## Why

Give a coding agent a feature and you usually get one of two bad outcomes:

- **One 3,000-line PR.** It probably works, but nobody can review it, so it either sits
  unmerged or gets merged on trust.
- **A conversation that drifts.** The agent starts coding before the design is clear, reviews
  its own work, says everything is fine, and quietly drops the edge cases you mentioned twenty
  messages earlier.

The models aren't the problem. The process is: one agent designs, builds and grades its own
work in one long context, and the human only sees the end result. hitl splits that loop apart.

| Without hitl | With hitl |
|---|---|
| The agent codes before the design is agreed | A spec is written, reviewed and **approved by you** before any plan exists |
| The same context that wrote the code reviews it | A **cold** reviewer, with no shared context, checks spec, plans and every slice |
| One huge diff at the end | The feature lands as **stacked slice PRs**, each the thinnest change a test can prove |
| Tests written after the code, if at all | Every slice is **test-first**: failing test, minimal code, green, commit |
| "Looks good to me" from the agent counts as done | A Stop hook **won't let the session end** while a spec or plan is unreviewed |
| You find the missed edge case in production | Declined review findings are written into the PR in plain words, so you can overrule them |

## The chain, step by step

```
 DESIGN SESSION (you + agent)                         IMPLEMENTATION SESSION (agents)
 ───────────────────────────                          ───────────────────────────────
 brainstorm ─▶ spec ─▶ /review-spec ─▶ YOU APPROVE     /implement-stack <handover>
                        (cold reviewer,                  for each slice:
                         ≤2 rounds)                        implementer  (TDD, local gates)
            ─▶ slice plans ─▶ /review-plan                 slice-reviewer (cold, vs plan)
                               (cold reviewer,             fixer        (applies findings)
                                ≤2 rounds)                 (elaborate, complete: + a second review)
                                                           evidence     (measures what the spec asked to see)
                                                           PR ─▶ parent branch
            ─▶ handover document ─────────────────────▶  draft umbrella PR ─▶ YOU REVIEW
```

1. **Design with the agent.** You brainstorm a feature together; the agent writes a short
   design spec and splits the work into vertical slices.
2. **A cold reviewer checks the spec.** A separate agent, with no access to your conversation,
   reports findings in six types: *missing, unclear, conflicts, breaks, unproven, mis-sliced*.
   The agent sorts every finding into *apply*, *decline* or *your call*. You answer the design
   questions one at a time.
3. **You approve the spec.** The agent writes one plan per slice, and those get the same cold
   review as one batch. A plan problem that is really a spec gap is fixed in the spec.
4. **A handover document closes the design session.** It holds the stack table (each slice's
   branch, parent and the one capability it owns) and the command that starts implementation.
5. **A fresh session implements the stack.** Per slice: an implementer works test-first, a
   cold slice reviewer compares the diff with the plan, a fixer applies the accepted findings,
   an evidence agent that saw none of that measures what the spec asked to be shown (see
   [evidence.md](evidence.md)), and a PR opens against the previous slice.
6. **You review small PRs, then one umbrella PR.** Nothing merges without you.

Every review loop is capped: **one round is too few, two is good, three is too many.** The
reviewer's "approved" means nothing on its own; what counts is the triage.

## Review modes

Each feature is reviewed in one of three modes, chosen once when its spec is first reviewed,
each one step heavier than the last.

- **simple** is the cold rounds above.
- **elaborate** makes the spec's second round an adversarial review that tries to break the
  design; each slice's code also gets an adversarial review after the cold slice review and its
  fixes, and a second fix pass before its PR opens.
- **complete** adds a security review that asks what an attacker would gain, at both places,
  alongside the adversarial one.

Every slice PR says which mode reviewed it. The exact rules are in
[the doctrine](../.hitl/HITL.md).

## Where you decide, and where the agents work

| You | The agents |
|---|---|
| What to build, and the trade-offs in the design | Writing the spec, the plans, the code and the tests |
| Approving the spec | Reviewing spec, plans and each slice, cold |
| Answering *your call* findings | Sorting findings into apply / decline / your call |
| Reviewing each slice PR and the umbrella PR | Applying fixes, running the local gates, opening PRs |
| Overruling a declined finding with a PR comment | Recording every decline in the PR, in plain words |

## Your first feature

```
> /hitl:brainstorming CSV export for the monthly report
```

The agent creates the branch `feat/csv-export` in its own worktree, brainstorms with you,
commits the spec and runs the spec review. You answer its questions and approve. It writes the
slice plans, reviews them, writes the handover document and prints a single line to start the
next session:

```
/hitl:implement-stack docs/superpowers/handover/csv-export.md
```

In a repository where hitl is installed, the commands carry no `hitl:` prefix:
`/implement-stack docs/superpowers/handover/csv-export.md`. Run it in a fresh session, go do
something else, and come back to a stack of draft PRs.

## The ideas behind it

- **Cold review beats self-review.** A reviewer that never saw the conversation can't be
  talked into agreeing with it.
- **Size is never a reason to skip a step.** A one-field change gets a one-paragraph spec, but
  it still gets a spec.
- **Vertical slices, never horizontal.** Each PR is the thinnest change a behaviour test can
  prove. A migration without the code that uses it isn't a slice.
- **The agent decides code; you decide design.** Code-level findings are settled by the
  orchestrator and written into the PR. Design questions come to you, one at a time.
- **You own the files.** No hidden runtime and no prompt you can't read or change.

[Back to the README](../README.md)
