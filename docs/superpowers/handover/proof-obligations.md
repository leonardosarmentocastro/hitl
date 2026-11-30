# Handover — proof-obligations

Launch: `cd .claude/worktrees/proof-obligations && claude --model opus` then `/implement-stack docs/superpowers/handover/proof-obligations.md`
Mode: start
Feature branch: feat/proof-obligations
Spec(s): docs/superpowers/specs/2026-11-30-proof-obligations-design.md

## Stack

| slice | plan | branch | parent | status | owns |
|---|---|---|---|---|---|
| 1 | docs/superpowers/plans/2026-11-30-proof-obligations-slice-1-declare.md | feat/proof-obligations-slice-1-declare | feat/proof-obligations | open #86 | A spec declares proof obligations and the spec gate checks them. |
| 2 | docs/superpowers/plans/2026-11-30-proof-obligations-slice-2-assign.md | feat/proof-obligations-slice-2-assign | feat/proof-obligations-slice-1-declare | open #87 | Every proof obligation is assigned to exactly one slice plan, checked at the plan gate. |
| 3 | docs/superpowers/plans/2026-11-30-proof-obligations-slice-3-prove.md | feat/proof-obligations-slice-3-prove | feat/proof-obligations-slice-2-assign | open #88 | A slice PR shows evidence measured by an independent agent. |
| 4 | docs/superpowers/plans/2026-11-30-proof-obligations-slice-4-keep-current.md | feat/proof-obligations-slice-4-keep-current | feat/proof-obligations-slice-3-prove | open #89 | Evidence stays current after fix-ups and is summarised in the umbrella PR. |

## Umbrella PR body

## TL;DR

- A spec can list what must be shown, not only what must be built
- Each slice pull request carries the evidence, measured by an agent that did not write the code
- The umbrella pull request summarises every such claim and its result

## Why

Today the human proves a feature works by hand: opening the application, comparing a screen against its design, running each scenario. Nobody has time to do that for everything, so some of it goes unchecked. Stating those checks in the spec lets an agent run them and put the result in the pull request, where the human reads it.

## Slices

<!-- stack -->
| slice | title | PR |
|---|---|---|
| 1 | declare — Implementation Plan | — |
| 2 | assign — Implementation Plan | — |
| 3 | prove — Implementation Plan | — |
| 4 | keep-current — Implementation Plan | — |
<!-- /stack -->
