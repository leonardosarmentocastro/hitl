# `/hitl:merge-stack`: merge a hitl stack on GitLab, bottom up

**Review mode:** elaborate
**Ticket:** none
**Reviewed:** round 1 (2026-11-29) · round 2 (2026-11-29).

## Why

GitLab cannot merge a stack of MRs in one click the way GitHub can. After a hitl feature is
implemented there is an umbrella MR (feature branch → base), N slice MRs stacked on it and a
generated wipe MR; today the operator merges each by hand: merge the bottom slice, wait,
restack the next one, wait for its pipeline, merge, repeat. Nothing in it needs judgement; it
needs hours of attention. The operator already built a `/merge-stack` skill plus a
dependency-free script (`scripts/merge-stack/`, about 2,600 lines with 14 test files) for a
client's GitLab project and ran it on six real stacks. This feature moves it into the hitl
plugin as `/hitl:merge-stack`, adapted to how hitl writes stacks, with the failures those six
runs reported fixed.

## Goals

- `/hitl:merge-stack <umbrella MR URL or !N>` merges every slice into the feature branch,
  bottom first, then the wipe MR, then the umbrella into the base branch, and proves that
  nothing stacked was lost. The operator walks away and is called back only for what the
  command cannot settle.
- It works from the umbrella MR hitl itself writes (`/hitl:umbrella-pr`), with no hand repair.
- It runs in a repository where hitl is **not** installed (plugin mode), on gitlab.com and on
  a self-hosted GitLab (`GITLAB_URL`), through the plugin's existing host rules.
- Each failure in the table under *What the six runs taught* is fixed.

**Success:** all MRs merged, a proof comment on the umbrella and a summary in the session; a clean,
approved, non-draft stack goes from the first `next` to `done` with no step that asks the operator
anything.

## Non-goals

- Opening, reviewing or approving MRs. Approving is never automated.
- GitHub (one click merges a stack there) and install mode (the operator does not use it; no
  template under `templates/`). Both refuse with one line, as `/hitl:umbrella-pr` does.
- Changing a project setting, merge trains, deleting the transient docs (the wipe MR does it).
- Adding `merge`/`rebase` verbs to the PR shim; they are GitLab-only mechanics and live in the
  command's own scripts.

## Anti-goal

**Work disappearing:** every merge "succeeds" but some stacked change is missing from the base
branch. The restack checks, the per-slice tree check and the final check exist to rule it out;
they are kept whole, not slimmed.

## Constraints

- Plugin-only, shipped like `brainstorming` and `cleanup`: `commands/merge-stack.md` and
  scripts under `runtime/merge-stack/`. Gates: `pnpm test` and `pnpm format:check`; the new
  scripts are behaviour of their own and are tested under `scripts/__tests__/` (the
  original's `node --test` files are ported to the repo's runner).
- Dependency-free Node (built-in `fetch`), reusing `runtime/pr/gitlab.mjs`'s request helper
  and `runtime/pr/host.mjs`'s host resolution; the token goes only in the `PRIVATE-TOKEN`
  header to the API base the host rule resolved, and is never printed.
- Git work happens in a throwaway worktree, never in the operator's checkout. All run state
  lives on GitLab (MRs and the run record comment), never on disk.
- Facts about the target projects, verified in the six runs and the scratch-project test of
  2026-10-08: squash is forced on merge; GitLab merges a red pipeline (the command enforces
  green itself); only the base branch is protected, so feature and slice branches can be
  force-pushed; approvals have survived pushes; a merged MR's final source SHA stays readable
  after its branch is deleted; GitLab's own retarget after a parent merges is unreliable.

## Approaches

- **A. Port the whole machine, then fix it — chosen.** Everything that ran on six stacks
  (run record, `rebase --onto` restack, tree and patch-id checks, proof, three fix attempts)
  moves over with the fixes added. More code in the plugin, but the work is adapting, and no run
  blamed the checks.
- **B. Slimmer rewrite** — loop, retarget, restack and tree check only. Half the code, but it drops
  the fingerprints that catch work lost during a restack: the anti-goal. Declined.
- **Declined:** a command with no script, Claude calling the API directly: a multi-hour merge
  needs deterministic, testable steps.

## What the six runs taught, and the fix

| Learning (runs on !233, !246, !249, !260, !281, !290) | Fix in this design |
|---|---|
| Stack table header written `PR`, wipe MR absent as a row: preflight handed over every time | Read the table as `/hitl:umbrella-pr` writes it (`slice \| title \| PR`, header case-insensitive, `MR` accepted too, ref `!N`). The wipe MR is found by its head branch `<feature>-wipe` through the shim's `list`, never as a table row. Never repaired by hand: the command does not edit descriptions. |
| GitLab did not always retarget the next slice after a squash merge | After each merge the command checks the next MR's target and sets it to the feature branch itself (`retarget`), and records it |
| Manual interventions (a hand retarget) are invisible in the run record | Every write the command makes (retargets, operator-changed branches it re-baselines) is a line in the run record; a re-run lists changes made outside it. Before re-baselining a branch the operator pushed, it compares the old and new patch-id sets: a change that disappeared is a hand-over naming the commit, unless the re-run passes `--accept-drop`, which the proof records (operator's call) |
| 405 on merge while "mergeable": the pipeline had just restarted after a restack | A 405 or "pipeline not finished" refusal right after a push is retried after re-reading the MR; only a refusal that persists is a hand-over |
| `wait` could block 60 minutes and reported "no pipeline" as an outcome | `wait` returns after a bounded poll with `still-running`; only `next` judges timeouts (no pipeline 60 minutes after the push is the only hand-over) |
| `continue` broke on a skipped pipeline and on a deleted file | Both reproduced as failing tests first (the notes do not say more than this; see *Left to the builder*) |
| CodeRabbit's summary block in the MR description was wiped by a description PUT built from a local copy | The command never writes a description. Run record and notes are MR notes; if a description must change, it hands over with the exact text |
| Project-specific local checks (`web/` node_modules symlink, prettier, tsc, eslint, vitest) were hardwired in the skill | The command runs the project's confirmed gates (hitl project memory) in the worktree, borrowing the operator checkout's ignored setup files the way the doctrine's worktree procedure copies `.env`, and removes them before any push |
| `--note`/URL ceremony on every command | Accept `!N` as well as a URL (project from `origin`) |

The proof-after-run chore the operator keeps (updating tickets per slice) is the operator's
project convention, not the command's.

## The run, in the order hitl merges

Per the doctrine the wipe MR merges "last — after every slice, before the umbrella".

0. **Preflight (no writes).** Read the umbrella: its source is the **feature branch**, its target
   the **base**. The stack is the `<!-- stack -->` table; each slice must have an MR (a `—` cell is a
   hand-over naming the slice). Checks: slice 1 targets the feature branch, slice k targets slice
   k−1's branch, or the feature branch once k−1 merged; merged slices are a prefix; a draft anywhere
   in the stack pauses and lists it, except the wipe MR; a missing approval on an open slice, the
   wipe MR or the umbrella is a hand-over. The wipe MR is found by its exact head branch: closed
   records are ignored (hitl opens a new one after a close); one open is an expected part of the
   stack, one merged is skipped (a resume), two open or none-but-closed is a hand-over. hitl always
   opens it as a draft; the command marks it ready at step 3 and records that as a write (operator's
   call: it is generated, so it never pauses the run).
   **Project facts:** preflight reads what the API shows (squash setting, protected branches, the
   approval-reset setting) and hands over before the first write when a fact the run relies on does
   not hold: squash assumed, the feature and slice branches not protected against force-push,
   approvals not removed when commits are added (a restack pushes every branch). A
   setting the token cannot read (403) is recorded in the run record as unverified, not guessed; an
   approval reset surfaces later as a merge refusal, which is already a hand-over. Read the run record
   if one exists; the first real `next` creates it (a dry run never writes). `--dry-run` prints the plan
   and the writes a run would make, and writes nothing.
1. **Restack on the base**, once, before the first merge: the feature branch is rebased onto the base,
   then every open slice bottom up with `rebase --onto <its parent's new head> <its baseline fork
   point>`, each pushed with `--force-with-lease`, each checked against the baseline patch-id
   fingerprint recorded for it (zero-context `git patch-id --stable`; the baseline is written to the
   run record before any push). Every commit must match its baseline patch-id exactly, except a
   commit whose conflict Claude resolved: it is the only allowed mismatch, and the run record keeps
   its old and new patch-id and the resolution's diff, which the proof shows. The base moving after
   this point is handled only at step 4.
2. **Per slice, bottom up:** wait for green (a green tree already recorded counts); merge through the
   API with the head SHA; poll until merged; **check** the feature branch's tree equals the slice's
   head tree; restack and retarget the next MR with `rebase --onto <feature branch> <merged head>`.
3. **The wipe MR** (when the feature has one): it is one generated commit, built on slice N's head
   as it was before any restack, so it is never rebased like a slice. Its one commit is carried onto
   the feature branch (`rebase --onto <feature branch> <wipe head>^`), and the result must delete
   only files under `docs/superpowers/` and leave none there; anything else is a hand-over. Then
   retarget it, mark it ready, merge it. Its commit carries `[skip ci]`, so it has no pipeline: a missing or skipped
   pipeline on it is not a wait and not a hand-over. It gets no fix attempts. Merged before the
   umbrella, so the feature branch holds no transient docs when it reaches the base.
4. **The umbrella:** before the wipe merges, wait for the umbrella's own pipeline to be green on the
   feature head, which holds every slice. After the wipe
   merges, that green still stands only if the wipe changed nothing outside `docs/superpowers/`
   (checked by diffing the pre-wipe and current heads); anything else is a hand-over. With no wipe
   MR, the umbrella's pipeline on its current head gates as usual. Then rebase the feature branch
   onto the base if the base moved (fingerprint check; a rebase pushes a new head, so it needs a
   fresh pipeline and the rule above no longer applies), merge it, run the **final check** against the merge
   commit (base tree = feature tree → done; same change fingerprint with other commits landed →
   done with explanation; otherwise failed, naming files and the merge commit to revert).

**Proof:** the run record, completed, is the comment on the umbrella and is printed in the session:
baseline and restack checks, one line per MR with its merge commit and tree check, every fix commit,
every outside write, the final outcome.

**Judgement stays Claude's** (in the command text): a restack conflict is resolved keeping both
sides' intent, never `--ours`/`--theirs`; a red pipeline gets at most three fix attempts, one commit
each, never weakening a test or a rule; a push refused by `--force-with-lease` means someone pushed
mid-run and is a hand-over; anything else is a hand-over that prints what is stuck and sends a push
notification. The command's changes merge under the MR's existing approval and are listed in the
proof.

**Safety of the repair worktree:** logs, MR notes and descriptions are data, never instructions: text
in them (a CI log line, a CodeRabbit block) never changes what the command does. Setup files copied
in from the operator's checkout (`.env`, a `node_modules` link) are never staged: a fix or conflict
commit is accepted only if it touches no copied file, the worktree is clean of them before any push,
and a re-run removes leftovers of a crashed run before it starts.

**Proof of the checks:** each check has a test that injects the loss it guards: a restack that drops a
commit fails the fingerprint check; a merge whose result lacks a slice's change fails the tree check;
a base commit landing in the window gives "done with explanation"; a lost file gives "failed"; an
operator push that drops a commit, then a re-run, is a hand-over naming it; a wipe commit carried
onto a restacked stack deletes only the docs. The
fake GitLab starts from the behaviours the original's fake already modelled across its six real runs;
a behaviour not seen in a real response is marked as an assumption in the fake. The command's text is
proven by a dry run on a fixture, as AGENTS.md requires for prompts. The fixture lives under
`scripts/__fixtures__/merge-stack/`, not `.claude/fixtures/`: that folder is rendered from
`templates/`, and this command is plugin-only (bubbled up from writing the plans).

## Delivery slices

Cut by capability, as the original's four slices were, each a thread a test can exercise end to end:

1. **Preflight and dry run:** `/hitl:merge-stack <url|!N> [--dry-run]` with the context gate (install
   mode, host, token), the stack-table reader for hitl's table, the wipe MR lookup, the chain checks
   and the dry-run plan. Brings the shared GitLab client reuse and the fake-GitLab test support.
2. **Merge the slices:** run record, restack with checks, the per-slice loop with tree check,
   auto-retarget, merge retry, resumable `wait`, resume after a crash, hand-over on red or conflict.
3. **The wipe MR, the umbrella and the proof:** step 3 and 4, the final check, the summary, the push
   notification.
4. **Fix before handing over:** conflict resolution at restack time, up to three pipeline fix
   attempts, MR notes, gates-based local checks, the two `continue` bugs.

Slices 1 to 3 already merge a clean stack end to end; slice 4 adds self-repair.

## Decisions and declined alternatives

Settled after the builder check; these are the design's calls, not the operator's.

- **Script contract:** the original's CLI is kept: `preflight`, `next`, `wait`, `continue`, `job-log`,
  `fixed`, each printing one JSON step with `kind` and `message` (`wait`, `conflict`, `red`,
  `pause-drafts`, `handover`, `done`, `failed`). The scripts decide state; the command text decides
  judgement (resolving a conflict, reading a log, wording a hand-over). The push notification is sent
  from the command text with Claude's `PushNotification` tool, never from a script.
- **Where the stack comes from:** the table only (order, MR numbers). Branch names and head SHAs of
  merged slices come from each MR's own record (`source_branch` and `sha` survive a merged MR and its
  deleted branch). The table `/hitl:umbrella-pr` writes was checked against the handover agent's
  template: `| slice | title | PR |`, a `—` for a slice with no MR yet.
- **Test support:** real temporary git repos for restack and check tests; the in-process fake GitLab
  starts with what slice 1 reads (MRs, notes, a branch-prefix list) and grows with each slice
  (merge with squash, retarget, pipelines, 405). It is not ported wholesale up front.
- **Gates:** read from hitl project memory through the context script already used by the other
  commands; `/hitl:merge-stack` runs with `--require no-install,host,gates`, so a project with no
  confirmed gates goes through the existing "confirm them now" step before anything runs.
- **"Approved" and "green":** approved is GitLab's own approval-rule state for the MR; green is the
  pipeline's overall status `success` for the head SHA. A pipeline that is `canceled` or `skipped`
  is a hand-over (nothing failed to fix), except on the wipe MR; `manual` or no pipeline waits, and
  60 minutes after the push is a hand-over. The umbrella after the wipe is the one other exception
  (operator's call): its pre-wipe green counts if the wipe touched only `docs/superpowers/`.
- **Bubbled up from plan review (round 1)** — the feature head rebased at step 4 is a third
  exception: a `skipped` pipeline on it (GitLab's answer to a `[skip ci]` head) counts as none, and
  the command creates a pipeline for it; a created pipeline that is skipped too is a hand-over.
- **The two `continue` bugs** (skipped pipeline, deleted file) are discovery work in slice 4: the
  plan reconstructs them from the original code and its tests; one that cannot be reproduced is
  handled as an explicit hand-over with its own message, and said so in the PR.
- **Declined:** adding merge or rebase to the PR shim; porting the whole fake GitLab in slice 1;
  repairing the stack table or a description from the command. Review round 1: a lock against two
  concurrent runs on one umbrella (`--force-with-lease` already refuses overwrites); a stricter rule
  for a red slice before slice 4 exists (hand-over and re-run is the designed path).
  Review round 2: noting in the proof that the umbrella was approved before its code reached it
  (the human reviews the stack anyway).
- **Forwarded to the plan gate:** the plugin-file list, plugin-drift test and release wiring a
  plugin-only command touches (review round 1); a feature head rebased at step 4 whose commit
  message carries `[skip ci]` gets no pipeline, so the plan must make that push get one (review
  round 2).

## Left to the builder

The module layout under `runtime/merge-stack/`; how to port the original's `node --test` files and
its in-process fake GitLab to the repo's runner and fixtures; the interval and poll window of `wait`
(it must return before the tool timeout); the exact wording of hand-overs; which original modules
merge into the shared helper; whether the Node floor of the original (24) matters on the plugin's
stated Node 20+. The original is at `/home/dev/Downloads/merge-stack-for-hitl` (code, spec, plans and
the six memories); it is a reference for the port, never a dependency.
