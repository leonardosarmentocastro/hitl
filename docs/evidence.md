# Evidence in the pull request

## TL;DR

- A spec lists what you would otherwise check by hand as **proof obligations**.
- Each obligation is proved by exactly one slice.
- An agent that wrote none of the code measures it, and the slice PR shows the result.
- A repository defines its own **kinds** of evidence in `AGENTS.md`; hitl ships none.
- The umbrella PR sums up every obligation of the feature in one table.

## Proof obligations

Some things you would otherwise check by hand before merging — a screen against its design, a
command run in a clean project. A spec lists them as **proof obligations**: what must be true,
what it is compared against, and how to measure it. Each one is proved by exactly one slice.

When that slice is finished, an independent agent — one that wrote none of the code and saw
none of the review — measures every obligation on the final code. The slice PR shows the result
as a table under `## Evidence`, and every row still failing comes first, with its reason, under
`## Needs you`. A fix-up that changes the slice's code measures it again, and the umbrella PR
sums up every obligation of the feature in one table. The full rules are in
[the doctrine](../.hitl/HITL.md).

## Kinds

hitl ships no kinds of evidence. A repository writes its own under `## Evidence kinds` in
`AGENTS.md` (in project memory where hitl is not installed), and an obligation names one so it
does not have to repeat the method.

## Two examples

Two kinds as a repository would write them, and one obligation using each:

```markdown
## Evidence kinds

### figma-match

- **Method:** Start the app with `pnpm dev`. Open the screen the Reference names. Take a
  full-page screenshot at 1440×900 on the slice's parent ("before") and on the slice
  ("after"). Read the design frame the Reference links; for every text, button and input in
  it, record font size, font weight, colour, height, padding and gap, and read the same
  properties from the rendered element's computed styles. One row per element and property.
- **Pass rule:** A row passes when the measured value equals the frame's value exactly —
  lengths in px, colours as hex.
- **Artefact:** The before and after screenshots side by side, then the table of expected
  against measured values.
- **Tools:** command: pnpm, tool: mcp__figma__*, tool: mcp__playwright__*
- **Applies when:** any change to a screen that has a design frame.
- **Touches:** next-env.d.ts

### skill-scenario

- **Method:** Copy the sandbox the Reference names into a new temporary directory. In it, run
  `claude -p "<the prompt in the Reference>" --plugin-dir <this repository>` — a fresh
  session that has seen nothing of this one. Then compare the directory with the end state
  the Reference lists, one row per listed item.
- **Pass rule:** A row passes when the item is exactly as listed. A session that ended in an
  error fails every row, whatever the directory holds.
- **Artefact:** One table row per listed item, and the session's last message as a text file.
- **Tools:** command: claude, command: git
- **Applies when:** any change to a skill, command or agent this plugin ships.
```

```markdown
## Proof obligations

### O1 — The Settings screen matches its design

- **Kind:** figma-match
- **Claim:** Every element of the Settings screen has the size, spacing, type and colour of
  its design frame.
- **Reference:** https://www.figma.com/design/<file>/<name>?node-id=<frame> — the screen is
  `/settings`, signed in as the seeded demo user.

### O2 — The export skill writes the report in an empty project

- **Kind:** skill-scenario
- **Claim:** Run in a project that has never used it, `/export-report` leaves one report file
  and changes nothing else.
- **Reference:** Sandbox `fixtures/empty-project`. Prompt: `/export-report last-month`. End
  state: `reports/last-month.md` exists; its first line is `# Report — last month`;
  `git status --porcelain` lists that file and no other.
```

## Not yet observed

Two things to watch on the first pull request that carries an image, on each host you use:
whether an image linked at its commit shows inline in the description of a private repository,
and whether its URL still answers after the slice is merged, after its branch is deleted, and
after a restack. Where the image does not show, its caption is still the link; how long a host
keeps a commit is not something hitl controls. One known gap, not something to watch for: when
the feature branch is rebased on the base branch, the evidence commits of the slices already
merged into it get new ids, and no step re-links those slice PR bodies — their links keep
naming the old commits, readable only as long as the host keeps them.

[Back to the README](../README.md)
