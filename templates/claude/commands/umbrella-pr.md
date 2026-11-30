---
<!-- hitl:mode installed -->
description: Open or refresh the draft umbrella PR (feature branch → main) from the handover document. Usage: /umbrella-pr [--dry-run]
<!-- hitl:mode no-install -->
description: Open or refresh the draft umbrella PR (feature branch → the repository's default branch) from the handover document. Usage: /umbrella-pr [--dry-run]
<!-- hitl:mode end -->
argument-hint: [--dry-run]
---

<!-- hitl:mode no-install -->
## Before anything: the hitl context

```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/context.mjs" --repo "$PWD" --plugin-root "${CLAUDE_PLUGIN_ROOT}" --require no-install,host,gates --format brief
```

- Exit 3 with `refused: "installed"` → print exactly the line below and stop:

  ```
  hitl is installed in this repository — run this repository's own umbrella-pr command (no hitl: prefix) instead.
  ```

- Exit 3 with `refused: "no-backend"` → print exactly the line below, with `<host>` the
  output's `host`, and stop, before any fetch, checkout or branch:

  ```
  No PR backend for this repository's host (<host>): hitl opens PRs on GitHub and GitLab. A self-hosted GitLab needs GITLAB_URL set to its address. Implement from the handover by hand.
  ```

  If the output also has a `problem`, print it on the next line: it names what is wrong
  with the `GITLAB_URL` that is set.

- Exit 3 with `refused: "no-gates"` → print `This project has no confirmed gates on this machine — confirm them now.`,
  read the doctrine (`${CLAUDE_PLUGIN_ROOT}/doctrine/HITL.md`), run its § Project memory,
  *Confirming gates*, then run this step again.
- Exit 2 → print its `error` and stop.
- Exit 0 → keep the printed `## hitl context (no-install)` block: it is appended, verbatim,
  to every agent brief in this command. Read the file on the "Doctrine:" line in full unless this session already has; it governs this command.

<!-- hitl:mode end -->
1. Feature branch and handover document as in `/handover` (step 1). Read the document.
<!-- hitl:mode installed -->
1b. The wipe PR — rebuild `<feature-branch>-wipe`, the one
<!-- hitl:mode no-install -->
1b. The wipe PR — archive the feature's documents and rebuild `<feature-branch>-wipe`, the one
<!-- hitl:mode end -->
   generated commit that deletes them, before the body is built. Fetch first: this is the
   command the human re-runs after slices merged on the host, and the parent's tip must be
   current.
<!-- hitl:mode installed -->
   ```bash
   git fetch -q --prune origin
   node scripts/hitl/wipe.mjs build --repo "$PWD" --feature-branch "<feature-branch>" --parent "<parent>" --base origin/main --shim scripts/hitl/pr.sh
   ```
<!-- hitl:mode no-install -->
   ```bash
   git fetch -q --prune origin
   node "${CLAUDE_PLUGIN_ROOT}/runtime/wipe.mjs" build --repo "$PWD" --feature-branch "<feature-branch>" --parent "<parent>" --shim "${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh"
   ```
<!-- hitl:mode end -->
   `<parent>` is the branch of the last stack-table row that has a PR not yet merged — a row
   with no PR (a `todo` slice) never counts (read the states from the step 2 list, run now), or the feature branch when no row has one. If `$ARGUMENTS` contains
<!-- hitl:mode installed -->
   `--dry-run`, add `--no-push` to the same call: nothing is pushed or opened. A
<!-- hitl:mode no-install -->
   `--dry-run`, add `--no-push` to the same call: nothing is archived, pushed or opened. A
<!-- hitl:mode end -->
   `refused` or `error` in the output → stop and report it verbatim. Keep its `status` and
   `ref` for the stack block in step 2. The wipe branch is never a stack-table row.
2. Build the body: everything under the handover document's `## Umbrella PR body` heading,
   a `###` ticket line included, stopping at the first `##` heading that is not
   `## TL;DR`, `## Why`, `## Slices`, `## Evidence` or `## Notes`, or at the end of the document. Never reshape it: a body written in an earlier shape (a
   `Plan:` line first, a `## Notes` section last) opens as it is, and a heading the feature
   added to its handover document is never copied. The `<!-- stack -->` table's PR column is refreshed from
<!-- hitl:mode installed -->
   `scripts/hitl/pr.sh list --head-prefix "<feature-branch>-slice-"` (every state; read
<!-- hitl:mode no-install -->
   `"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh" list --head-prefix "<feature-branch>-slice-"` (every state; read
<!-- hitl:mode end -->
   `number`, `ref`, `head` and `state` from each record; a PR cell shows the record's `ref` —
   `#12` on GitHub, `!12` on GitLab).
   Inside the `<!-- stack -->` markers, after the table, one line by the wipe's `status`:
   - `built`: `Required before merge: <ref> removes the transient docs — merge it last. Fix-ups happen before it merges.`
   - `merged`: `Transient docs removed by <ref>.`
   - `would-build` (a dry run): `Required before merge: the wipe PR (not built in a dry run).`
   - `nothing-to-wipe`: no line.
2b. The evidence summary — a script builds it from the slices' measured results; nothing is
   measured here and you write no row of it.
   - When the wipe's `status` is `merged`, skip this step — leave the evidence section exactly
     as it is: the results left the branches with the documents.
   - `<feature>` is the handover document's basename without `.md`. `<tmp>` is a private
     temporary directory, made as § 0a of `/implement-stack` makes its own, and removed when
     this step ends, whatever its outcome:

     ```bash
     d=$(mktemp -d "${TMPDIR:-/tmp}/hitl-umbrella.XXXXXX") && chmod 700 "$d" && echo "$d"   # <tmp>
     rm -rf "<tmp>"                                                                         # at the end of step 2b
     ```

     In `<tmp>`, for each stack-table row that has a PR in the step 2 list, read its
     `results.json`: a `merged` PR's from the feature branch, an open one's from the slice's
     own branch. Skip a row whose PR is `closed` (declined, not merged): its results prove
     nothing the feature will carry, so they are never counted under "Proved in".
<!-- hitl:mode installed -->
     ```bash
     git show origin/<feature-branch>:docs/superpowers/evidence/<feature>/slice-<N>/results.json > "<tmp>/slice-<N>.json"   # a merged PR
     git show origin/<slice branch>:docs/superpowers/evidence/<feature>/slice-<N>/results.json > "<tmp>/slice-<N>.json"     # an open PR
     ```
<!-- hitl:mode no-install -->
     ```bash
     git show origin/<feature-branch>:docs/superpowers/evidence/<feature>/slice-<N>/results.json > "<tmp>/slice-<N>.json"   # a merged PR
     git show origin/<slice branch>:docs/superpowers/evidence/<feature>/slice-<N>/results.json > "<tmp>/slice-<N>.json"     # an open PR
     ```
<!-- hitl:mode end -->
     A `git show` that fails means that slice has none: delete its empty file and go on.
   - No file at all → leave the evidence section exactly as it is; do not call the script.
     Otherwise build the block, with one `--results` per file, one `--pr <N>=<ref>` per row
     with a PR that is not `closed` (`<ref>` from its record), and every path listed under the
     handover document's `Spec(s):` after `--specs`: an obligation the specs declare and no
     file reports — its PR closed, no PR yet, or no results on its branch — then shows as
     `not proved` instead of dropping out of the table:
<!-- hitl:mode installed -->
     ```bash
     node scripts/hitl/evidence.mjs summary --results "<tmp>/slice-<N>.json" --pr <N>=<ref> --specs <every Spec(s): path> > "<tmp>/block.md"
     ```
<!-- hitl:mode no-install -->
     ```bash
     node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" summary --results "<tmp>/slice-<N>.json" --pr <N>=<ref> --specs <every Spec(s): path> > "<tmp>/block.md"
     ```
<!-- hitl:mode end -->
     Exit 2 → there is no block: leave the evidence section exactly as it is and report the
     script's lines verbatim after the `created:` / `updated:` line. Never stop for it.
   - With a block, the new body (step 2's copy, written to `<tmp>/body.md`) is the output of:
<!-- hitl:mode installed -->
     ```bash
     node scripts/hitl/evidence.mjs splice --body "<tmp>/body.md" --block "<tmp>/block.md"
     ```
<!-- hitl:mode no-install -->
     ```bash
     node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" splice --body "<tmp>/body.md" --block "<tmp>/block.md"
     ```
<!-- hitl:mode end -->
     Its exit 2 → keep step 2's copy and report `evidence not refreshed: <the script's line>`.
3. If `$ARGUMENTS` contains `--dry-run`: print the body after step 2b in a fenced block and
   stop.
<!-- hitl:mode installed -->
4. Otherwise:
   ```bash
   git fetch -q origin
   git rev-parse --verify -q origin/<feature-branch> >/dev/null || { echo "refused: <feature-branch> is not pushed"; exit 1; }
   scripts/hitl/pr.sh list --head-prefix "<feature-branch>" --state open
   ```
   `N` is the `number` of the record whose `head` is exactly `<feature-branch>` and whose
   `base` is `main`; there is none if no such record.
   - No PR: write the body to a temp file and
     `scripts/hitl/pr.sh create --draft --base main --head <feature-branch> --title "<feature title from the spec's H1>" --body-file <tmp>`.
     Report `created: <ref> (draft)` with `<ref>` from the returned record.
   - PR exists: fetch its body (`scripts/hitl/pr.sh view N`, the `body` field). Replace ONLY
     the text between `<!-- stack -->` and `<!-- /stack -->` with the refreshed table and its wipe line; leave
     every byte outside the stack markers and the evidence markers untouched. If the stack
     markers are absent, report
     `refused: <ref> has a hand-written body without stack markers` and stop. When step 2b
     produced a block, write the body with the stack replaced to `<tmp>/body.md` and replace
     its evidence section with
     `node scripts/hitl/evidence.mjs splice --body "<tmp>/body.md" --block "<tmp>/block.md"`;
     a body without the evidence markers gains the block at its end. Its exit 2 → keep the
     body with only the stack replaced and add `evidence not refreshed: <the script's line>`
     to the report. Otherwise leave the evidence section exactly as it is. Then
     `scripts/hitl/pr.sh edit N --body-file <tmp>` and report `updated: <ref>`, `<ref>` being that record's `ref`.
<!-- hitl:mode no-install -->
4. Otherwise:
   ```bash
   git fetch -q origin
   git rev-parse --verify -q origin/<feature-branch> >/dev/null || { echo "refused: <feature-branch> is not pushed"; exit 1; }
   "${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh" list --head-prefix "<feature-branch>" --state open
   ```
   `N` is the `number` of the record whose `head` is exactly `<feature-branch>` and whose
   `base` is the branch on the hitl context block's `Base:` line (`<Base>`); there is none if no such record.
   - No PR: write the body to a temp file and
     `"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh" create --draft --base "<Base>" --head <feature-branch> --title "<feature title from the spec's H1>" --body-file <tmp>`.
     Report `created: <ref> (draft)` with `<ref>` from the returned record.
   - PR exists: fetch its body (`"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh" view N`, the `body` field). Replace ONLY
     the text between `<!-- stack -->` and `<!-- /stack -->` with the refreshed table and its wipe line; leave
     every byte outside the stack markers and the evidence markers untouched. If the stack
     markers are absent, report
     `refused: <ref> has a hand-written body without stack markers` and stop. When step 2b
     produced a block, write the body with the stack replaced to `<tmp>/body.md` and replace
     its evidence section with
     `node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" splice --body "<tmp>/body.md" --block "<tmp>/block.md"`;
     a body without the evidence markers gains the block at its end. Its exit 2 → keep the
     body with only the stack replaced and add `evidence not refreshed: <the script's line>`
     to the report. Otherwise leave the evidence section exactly as it is. Then
     `"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh" edit N --body-file <tmp>` and report `updated: <ref>`, `<ref>` being that record's `ref`.
<!-- hitl:mode end -->
5. Never mark the PR ready for review; never merge.
