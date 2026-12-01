# Staying up to date

## TL;DR

- Every feature or fix merged into hitl is released automatically, within minutes.
- Turn on auto-update once: `/plugin` → **Marketplaces** → `hitl` → enable auto-update.
- By hand: `claude plugin marketplace update hitl`, then `claude plugin update hitl`.
- In an installed repository, `/hitl:diff` shows what changed and `--apply` opens the upgrade PR.
- `/hitl:customize` changes one rule at a time; `/hitl:help` shows where you stand.

## New versions

Every feature or fix merged here is released automatically, so a new version exists within
minutes of the merge. Claude Code does not update plugins from this marketplace on its own by
default; to turn that on once, run `/plugin`, open **Marketplaces**, pick `hitl` and enable
auto-update. Claude Code then updates shortly after a session starts.

To update by hand:

```bash
claude plugin marketplace update hitl
claude plugin update hitl
```

then start a new session or run `/reload-plugins`.

## `/hitl:diff`

In a repository where hitl is installed, `/hitl:diff` shows what changed upstream since your
installed version, file by file, next to your own edits, with each version's notes. `--apply`
writes the change and opens the upgrade PR.

## `/hitl:customize`

Changes one rule at a time (round limits, slice size, testing rules, ...). It asks you
questions, then edits the marked paragraph of [the doctrine](../.hitl/HITL.md). It refuses to
touch the few lines the scripts parse.

## `/hitl:help`

Shows where your install stands, what to run next, and which prerequisites are missing.

[Back to the README](../README.md)
