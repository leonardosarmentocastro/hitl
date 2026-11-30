# Handover — merge-stack

Launch: `cd .claude/worktrees/merge-stack && claude --model opus` then `/implement-stack docs/superpowers/handover/merge-stack.md`
Mode: start
Feature branch: feat/merge-stack
Spec(s): docs/superpowers/specs/2026-11-29-merge-stack-design.md

## Stack

| slice | plan | branch | parent | status | owns |
|---|---|---|---|---|---|
| 1 | docs/superpowers/plans/2026-11-29-merge-stack-slice-1-preflight.md | feat/merge-stack-slice-1-preflight | feat/merge-stack | open #79 | reading and validating a hitl stack on GitLab — `/hitl:merge-stack <url\|!N> [--dry-run]` reads the umbrella, its slices, the wipe MR and the project facts, and prints the plan or the reason it cannot run, writing nothing. |
| 2 | docs/superpowers/plans/2026-11-29-merge-stack-slice-2-merge-slices.md | feat/merge-stack-slice-2-merge-slices | feat/merge-stack-slice-1-preflight | open #80 | merging every slice into the feature branch, bottom up: a run record on the umbrella, the restack on the base with its patch-id checks, the per-slice loop (green, merge, tree check, restack and retarget the next), resume, and a hand-over on red or conflict. |
| 3 | docs/superpowers/plans/2026-11-29-merge-stack-slice-3-wipe-and-umbrella.md | feat/merge-stack-slice-3-wipe-and-umbrella | feat/merge-stack-slice-2-merge-slices | open #81 | finishing a run. This slice merges the wipe MR (its one commit carried over, marked ready, docs-only checked), gates and merges the umbrella into the base, runs the final check, and posts the proof, with the notification on done, failed and hand-over. |
| 4 | docs/superpowers/plans/2026-11-29-merge-stack-slice-4-fixing.md | feat/merge-stack-slice-4-fixing | feat/merge-stack-slice-3-wipe-and-umbrella | open #82 | self-repair. Restack conflicts are resolved and finished with `continue`, a red pipeline gets up to three fixes recorded with `fixed`, job logs are read with `job-log`, and fixes are checked locally with the project's gates in a repair worktree that never pushes a copied setup file. |

## Umbrella PR body

## TL;DR

- New `/hitl:merge-stack` command merges a whole GitLab stack, bottom slice first, unattended
- Wipe and umbrella MRs merge last, with a proof comment that nothing stacked was lost
- Restack conflicts and red pipelines get fixed before the operator is called back

## Why

GitLab cannot merge a stack of MRs in one click, so after a hitl feature is implemented the operator merges each slice by hand, restacking and waiting on pipelines for hours. None of that needs judgement. This command does it for them and checks along the way that no stacked change goes missing.

## Slices

<!-- stack -->
| slice | title | PR |
|---|---|---|
| 1 | Preflight and dry run Implementation Plan | — |
| 2 | Merge the slices Implementation Plan | — |
| 3 | The wipe MR, the umbrella and the proof Implementation Plan | — |
| 4 | Fix before handing over Implementation Plan | — |
<!-- /stack -->
