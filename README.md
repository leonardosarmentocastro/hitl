<p align="center">
  <img src=".github/art/logo.svg" width="360" alt="A cartoon robot sits on top of a hamster wheel and dangles a golden sparkle on a fishing rod in front of a human who runs inside the wheel." />
</p>

# hitl

> **Let coding agents do the typing. Keep the decisions.**

hitl is a Claude Code plugin that runs a human-in-the-loop delivery workflow: agents design,
build and review a feature in small steps, and you decide only what matters.

- **Cold reviews at every stage.** Reviewers that never saw your conversation check the spec,
  the plans and every slice of code.
- **Small stacked PRs, built test-first.** Each PR is the thinnest change a test can prove.
- **You decide only the design questions.** The agents settle the rest and write down why.

## Quick start

You need [Claude Code](https://claude.com/claude-code), Node 20+ and git. On GitHub,
[`gh`](https://cli.github.com/) installed and signed in; on GitLab, a `GITLAB_TOKEN` with the
`api` scope, and `GITLAB_URL` set to the instance's address for a self-hosted GitLab.

```bash
claude plugin marketplace add obra/superpowers-marketplace
claude plugin install superpowers@superpowers-marketplace

claude plugin marketplace add leonardosarmentocastro/hitl
claude plugin install hitl@hitl
```

Then, in any repository: `/hitl:brainstorming <what you want to build>`.

- Optional: [Matt Pocock's skills](https://github.com/mattpocock/skills)
  (`npx skills add mattpocock/skills`), which `/hitl:grill-me` needs.
- For a repository that should own the workflow, run `/hitl:init`: see
  [docs/install-into-repo.md](docs/install-into-repo.md).

## Commands

### You type these

| Command | What it does |
|---|---|
| `/hitl:brainstorming` | Starts a feature: its own worktree and branch, then a design conversation that ends in a spec |
| `/hitl:grill-me` | The same start, opened by a grill when you cannot see the feature's shape yet |
| `/hitl:implement-stack` | Builds every slice from the handover document: implement, review, fix, measure, one PR each |
| `/hitl:merge-stack` | Merges a stack on GitLab bottom up: slices, then the wipe MR, then the umbrella |
| `/hitl:init` | Installs the workflow into this repository; `--adopt` records a copy you made by hand |
| `/hitl:diff` | Shows what changed upstream since your installed version; `--apply` opens the upgrade PR |
| `/hitl:customize` | Changes one workflow rule at a time, by asking you questions |
| `/hitl:help` | Shows where your install stands, what to run next, and what is missing |
| `/hitl:cleanup` | Removes the worktrees finished design sessions left behind, once each is safe to remove |

### The chain runs these for you

You can also type them by hand.

| Command | What it does |
|---|---|
| `/hitl:review-spec` | A cold review of the spec, then a triage you answer one question at a time |
| `/hitl:review-plan` | A cold review of every slice plan as one batch |
| `/hitl:handover` | Writes the handover document that starts the build session |
| `/hitl:review-slice` | A cold review of one slice's diff against its plan |
| `/hitl:umbrella-pr` | Opens or refreshes the draft umbrella PR that collects the slices |

In a repository where hitl is installed, six commands also come without the `hitl:` prefix:
these five and `implement-stack`.

## Agents

| Agent | What it does |
|---|---|
| `spec-reviewer` | Reviews one spec, cold, before any plan or code exists |
| `plan-reviewer` | Reviews every slice plan of a feature, cold, against the spec |
| `slice-reviewer` | Reviews one slice's diff, cold, against its plan and the stack |
| `adversarial-reviewer` | Tries to make the design or the code fail (elaborate and complete mode) |
| `security-reviewer` | Asks what an attacker would gain (complete mode) |
| `implementer` | Builds one slice plan, test-first, and runs the local gates |
| `fixer` | Applies the accepted review findings to a slice, test-first |
| `evidence` | Measures what the spec asked to see, on code it did not write |
| `handover` | Writes the handover document from the spec, the plans and the branches |

## How it works

<p align="center">
  <img src=".github/art/how-it-works.svg" width="100%" alt="How hitl works, in four acts. Act 1, the interview: the agent asks, you answer and notes are taken; a second agent types the notes into the spec. Act 2, the review: you pick how hard the spec is reviewed, simple (one cold read), elaborate (plus one who tries to break it) or complete (plus a security audit), and the reviewers fill a findings table, each row with a severity. Act 3, the verdict: the agent sorts the findings into apply, decline and your call, asks you about the last, and amends the spec for up to two rounds; you approve; the plans become small numbered slices, reviewed the same way, and the handover letter is written. Act 4, the build: in a new session the letter reaches an agent's desk and starts the wheel; each slice does one lap past implementer, reviewer, fixer and evidence and becomes one PR; an umbrella opens over the pile and you, seated, review it." />
</p>

The chain step by step, the three review modes and who decides what:
[docs/how-it-works.md](docs/how-it-works.md).

## Staying up to date

Releases are automatic. Turn on auto-update once: `/plugin` → **Marketplaces** → `hitl` →
enable auto-update. By hand: `claude plugin marketplace update hitl`, then
`claude plugin update hitl`. More in [docs/updating.md](docs/updating.md).

## Docs

- [How it works](docs/how-it-works.md): the chain, the review modes, who decides what, the ideas behind it.
- [Install into a repository](docs/install-into-repo.md): `/hitl:init`, what it writes, and plugin mode compared.
- [Evidence](docs/evidence.md): proof obligations, kinds, and what the PR shows.
- [Staying up to date](docs/updating.md): updates, `/hitl:diff`, `/hitl:customize`, `/hitl:help`.
- [Developing](docs/developing.md): the local gates, the drift rule and the drawings.

## License

[MIT](LICENSE).
