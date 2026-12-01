# Install hitl into a repository

## TL;DR

- `/hitl:init` writes the workflow into your repository; you commit it like any other change.
- `/hitl:init --adopt` records a copy you already made by hand, without rewriting it.
- After the install your repository owns every file; the plugin can even be uninstalled.
- Without an install, `/hitl:brainstorming` runs the same chain from the plugin.
- Plugin mode keeps its memory on your machine; installed mode keeps it in the repository.

## `/hitl:init` and `--adopt`

Inside the repository you want to set up, with the plugin installed (see the
quick start in [the README](../README.md)):

```
/hitl:init
```

`/hitl:init` reads your tree, asks one question per thing it finds (CI, which testing rules
apply), shows you what it will write, and writes it. Commit the result like any other change.

Already copied the workflow by hand? `/hitl:init --adopt` records what you have without
rewriting it. It first moves a doctrine and reviewer context it finds in the old places into
`.hitl/`, and points `CLAUDE.md` at the doctrine's new place.

## What lands in your repository

With `/hitl:init`, hitl is **installer-only**. Nothing runs from the plugin: your repository
owns every file, and you change them by pull request like any other code. You can uninstall the
plugin and the workflow keeps working.

| Path | What it is |
|---|---|
| `.hitl/HITL.md` | The workflow rules, written for agents and humans alike |
| `.claude/agents/` | `spec-reviewer`, `plan-reviewer`, `slice-reviewer`, `implementer`, `fixer`, `handover`, `adversarial-reviewer`, `security-reviewer`, `evidence` |
| `.claude/commands/` | `/review-spec`, `/review-plan`, `/review-slice`, `/handover`, `/implement-stack`, `/umbrella-pr` |
| `.claude/hooks/` + `settings.json` | The Stop hook that blocks the turn while a spec or plan is unreviewed |
| `.hitl/review-context.md` | What reviewers should know about *your* repo |
| `scripts/hitl/` | A small PR shim (swappable code-host backend), the wipe builder and the evidence script |
| `.hitl/manifest.json` | Install record (version, choices, file hashes), used only by `/hitl:diff` and `/hitl:help` |

Specs and plans live under `docs/superpowers/` only while a feature is in progress: they leave
through a generated draft PR, `<feature branch>-wipe`, built by `/umbrella-pr` and merged last —
after every slice, before the umbrella PR. The umbrella PR description is the record that
lasts.

## Plugin mode and installed mode

Some repositories cannot take the install: no permission to commit tooling, a team that has not
agreed to it, a client project. There, type `/hitl:brainstorming` instead of starting a feature
by hand. It checks the prerequisites, puts the session in its own worktree on a feature branch,
confirms the project's local gates with you, and runs the same chain from the plugin: reviewed
spec, reviewed plans, a handover, then `/hitl:implement-stack` in a new session for the stacked
draft PRs and the umbrella PR. Nothing hitl-owned is committed; only the feature's own
documents under `docs/superpowers/`, as always.

When you cannot see the feature's shape yet, type `/hitl:grill-me` instead. It is the same
start, but the design conversation opens with a grill
([Matt Pocock's skills](https://github.com/mattpocock/skills), `npx skills add mattpocock/skills`):
you confirm a summary of what the grill settled, and the brainstorm writes the spec from it.

- **Memory lives on your machine**, in `~/.hitl/projects/<host>/<owner>/<repo>/`: the local
  gates, what reviewers should know, extra PR sections. hitl asks before it remembers anything,
  and every worktree and clone of the project reads the same memory.
- **Code hosts: GitHub and GitLab.** hitl labels the merge requests it opens `hitl` and finds
  them by that label.
- **The wipe PR merges last.** hitl copies the feature's documents to
  `~/.hitl/projects/<…>/features/` and opens a generated draft PR, `<feature branch>-wipe`,
  that deletes them from the branch. It is rebuilt on every `/hitl:umbrella-pr` run. As in an
  installed repository, merge it after every slice and before the umbrella PR.
- **`/hitl:cleanup`** removes a finished feature's worktree and branches, and tells you if the
  documents reached your main branch because the wipe PR did not merge first.
- **`/hitl:merge-stack <umbrella MR URL | !N>`** merges a stack on GitLab bottom up: the slices
  into the feature branch, then the wipe MR, then the umbrella. `--dry-run` shows the plan, or
  why the stack cannot run, and changes nothing.

In a repository that did run `/hitl:init`, `/hitl:brainstorming` and `/hitl:grill-me` follow
that repository's own rules instead. The rules themselves are in
[the doctrine](../.hitl/HITL.md).

[Back to the README](../README.md)
