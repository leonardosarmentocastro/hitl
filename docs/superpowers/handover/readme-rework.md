# Handover — readme-rework

Launch: `cd .claude/worktrees/readme-rework && claude --model opus` then `/implement-stack docs/superpowers/handover/readme-rework.md`
Mode: start
Feature branch: docs/readme-rework
Spec(s): docs/superpowers/specs/2026-12-01-readme-rework-design.md

## Stack

| slice | plan | branch | parent | status | owns |
|---|---|---|---|---|---|
| 1 | docs/superpowers/plans/2026-12-01-readme-rework-slice-1-readme-docs.md | docs/readme-rework-slice-1-readme-docs | docs/readme-rework | open #94 | The new README, the five docs pages, the two drawings with their scripts, the `AGENTS.md` line and the docs test. |

## Umbrella PR body

## TL;DR

- Short README: what hitl is, quick start, every command, staying current
- Deeper explanations moved to small docs pages, each opening with a TL;DR
- Animated logo and a four-act cartoon of the delivery chain

## Why

Today's README is 345 lines of prose, and newcomers stop reading before they reach the install
commands. The new one is a short map someone can scan in about a minute, leading with the
fastest way to start, while the detail lives in linked pages for those who want it.

## Slices

<!-- stack -->
| slice | title | PR |
|---|---|---|
| 1 | readme-docs — Implementation Plan | — |
<!-- /stack -->
