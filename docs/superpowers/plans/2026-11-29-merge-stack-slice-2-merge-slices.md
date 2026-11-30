# merge-stack — slice 2: Merge the slices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Owns:** merging every slice into the feature branch, bottom up: a run record on the umbrella, the restack on the base with its patch-id checks, the per-slice loop (green, merge, tree check, restack and retarget the next), resume, and a hand-over on red or conflict.

**Reviewed:** round 1 (2026-11-29) · round 2 (2026-11-29).

**Goal:** `/hitl:merge-stack !42` merges every slice of a clean stack into the feature branch, surviving a crash, and stops with a named reason on anything it cannot settle.

**Architecture:** `next` is a state machine with no local state, ported from the original `next.mjs`. Each call reads the stack (slice 1's `readStack`) and the run record note, makes writes until it must wait or hand over, and returns one step. Git work happens in a throwaway worktree under the OS temp directory. Fixing is not in this slice: `red` and `conflict` are hand-overs here.

**Tech Stack:** as slice 1, plus real temporary git repositories for restack tests.

**Spec:** `docs/superpowers/specs/2026-11-29-merge-stack-design.md`

## Global Constraints

- All of slice 1's Global Constraints.
- Run record marker: `<!-- hitl:merge-stack run-record v1 -->`. The record lives in one note on the umbrella, created by the first `next` call (a dry run never writes).
- Fingerprint: `git patch-id --stable` over `git diff -U0 <fork>..<head>`. Each baseline branch also records the ordered list of per-commit patch-ids (`patchIds`).
- Merges pass `sha` (the head) and `squash: true`.
- `wait` returns within 9 minutes (poll interval 30 s), so a background call never outlives the tool. Only `next` judges timeouts: with no pipeline 60 minutes after the push, or a pipeline running 60 minutes after its `created_at`, it hands over.
- A merge answered 405, 406 or 422 while the MR is not `cannot_be_merged` is re-read and retried up to 3 times, 20 s apart. A refusal that persists is a hand-over naming GitLab's message.
- Approximately 20 files: this slice ports the core of the original (git, restack, run record, merge, wait, next) together with their tests. It crosses the tripwire because the per-slice loop cannot be proven without all of them (no horizontal split).

## Review Focus

- GitLab keeps the merged slice's branch and does not retarget the next MR → the command retargets it, and the record has a `retarget` write line (Task 4).
- A 405 right after a restack push, while the MR reads as mergeable → retried, and then merged (Task 4).
- A crash between a merge and its tree check → the next `next` runs the check first (Task 5).
- The operator force-pushes a slice after a hand-over and drops a commit → a hand-over naming the commit. `--accept-drop` adopts the push and records it (Task 3).
- The base moves during the run, after the first merge → no restack mid-stack (step 4 owns it, in slice 3) (Task 5).

---

### Task 1: Git helpers and the test repos

**Files:**
- Create: `runtime/merge-stack/git.mjs`, a port of the original `git.mjs` with `perCommitPatchIds(dir, fork, head): string[]` added.
- Create: `scripts/__tests__/helpers/merge-stack/gitFixture.ts`, `stackRepo.ts`, `threeSliceStack.ts`, ports of the original `__tests__/support/` files: a bare origin with `main`, a feature branch and N slices.
- Test: `scripts/__tests__/merge-stack/git.test.ts`

**Interfaces:**
- Produces: `git, treeOf, headOf, forkPoint, fingerprint(dir, from, to), perCommitPatchIds, ensureCommit, contains, worktreeName(repoRoot, iid), worktreePath(name), rebaseState, unmergedFiles, openWorktree(repoRoot, name, { keepRebase }), closeWorktree`, with the same signatures as the original.

- [ ] **Step 1: Write the failing tests** by porting the original `git.test.ts` cases, and add two:
  - `fingerprint ignores a base edit next to the change`.
  - `perCommitPatchIds lists one id per commit, oldest first`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** by porting the original.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(merge-stack): git helpers`.

### Task 2: The run record

**Files:**
- Create: `runtime/merge-stack/runRecord.mjs`, `runtime/merge-stack/proof.mjs` (lines for the baseline, merges and writes; slice 3 adds the final check)
- Modify: `scripts/__tests__/helpers/merge-stack/fakeClient.ts` (notes: create, update, list)
- Test: `scripts/__tests__/merge-stack/runRecord.test.ts`

**Interfaces:**
- Produces: `MARKER`, `newRecord(baseline, facts)`, `renderRecord`, `parseRecord`, `loadRecord(gitlab, iid) → { noteId, data } | null`, `saveRecord(gitlab, iid, noteId, data, lines) → noteId`, ported from the original.
- Produces: the record gains `facts` (slice 1's `stack.facts`, so `resetOnPush: null` is shown as unverified) and `writes: { kind: "retarget" | "rebaseline" | "accept-drop" | "undraft", iid?, branch?, detail, at }[]`.
- Produces: `renderProof(stack, record): string[]`.

- [ ] **Step 1: Write the failing tests** by porting the original `runRecord.test.ts`, and add:
  - `a record round-trips facts and writes`.
  - `a note whose marker is missing is not a record`.
- [ ] **Step 2: Run** them, then **implement**, then **run** them again. Expected: FAIL, then PASS.
- [ ] **Step 3: Commit** `feat(merge-stack): run record`.

### Task 3: The restack and the outside-change check

**Files:**
- Create: `runtime/merge-stack/restack.mjs`, a port of the original.
- Test: `scripts/__tests__/merge-stack/restack.test.ts`

**Interfaces:**
- Produces: `chainOf, baseline(dir, stack)`. Each slice and the feature branch get `{ head, fork, fingerprint, patchIds }`. Also `needsRestack, snapOf, rebaseOnto(dir, head, onto, upstream, { keep }), pushWithLease(dir, branch, expected, sha), restackAll(dir, stack, record, hooks), reconcile(dir, links, record, heads, { acceptDrop })`.
- `reconcile` change: before it re-baselines a branch the operator pushed, it compares `patchIds`. Any old id missing from the new list returns `{ kind: "dropped", branch, commits: [{ sha, subject }] }`. With `acceptDrop`, it re-baselines instead and pushes an `accept-drop` write that names those commits.

- [ ] **Step 1: Write the failing tests** by porting the original `restack.test.ts` cases (an interrupted restack resumes, a slice that branched before its parent's last commit, a dropped commit fails the fingerprint, a `main` edit next to a change passes). Add:
  - `an operator push that drops a commit is reported as dropped`.
  - `acceptDrop re-baselines and records the commits`.
  - `an operator push that keeps every commit re-baselines with a rebaseline write`.
- [ ] **Step 2: Run** them, then **implement**, then **run** them again. Expected: FAIL, then PASS.
- [ ] **Step 3: Commit** `feat(merge-stack): restack with patch-id checks`.

### Task 4: Merge a slice and retarget the next

**Files:**
- Create: `runtime/merge-stack/mergeSlice.mjs`
- Modify: `runtime/merge-stack/gitlab.mjs` (`merge(iid, { sha, squash: true }) → { status, json }` with `allow: [405, 406, 409, 422]`, `retarget(iid, base)`, `listMrPipelines(iid)`)
- Modify: `scripts/__fixtures__/fake-gitlab/server.mjs` (`PUT .../merge` which squashes into the target ref on a configured bare repo, or answers a scripted status; `GET .../pipelines`). Modify `fakeClient.ts` to match.
- Test: `scripts/__tests__/merge-stack/mergeSlice.test.ts`, plus client cases in `gitlab.test.ts`

**Interfaces:**
- Produces: `mergeSlice(ctx, { iid, sha }) → { kind: "merged", commit, tree, ok } | { kind: "refused", message }`. `ok` means the feature branch's tree equals the slice head's tree.
- Produces: `retargetNext(ctx, nextMr, feature, record) → boolean`. It retargets when `nextMr.target !== feature`, pushes a `retarget` write, and returns whether it wrote.

- [ ] **Step 1: Write the failing tests** by porting the original `mergeSlice.test.mjs`, including `waits out GitLab's mergeability check` (`merge_status: checking`). Add:
  - `merges with sha and squash`.
  - `retries a 405 while mergeable, then merges`: the fake answers 405 twice, then 200.
  - `hands over after 3 refusals with GitLab's message`.
  - `cannot_be_merged is not retried`.
  - `retargets the next MR when GitLab kept the old target and records it`.
  - `does nothing when GitLab already retargeted`.
  - Client case: `merge sends sha and squash in the body`.
- [ ] **Step 2: Run** them, then **implement**, then **run** them again. Expected: FAIL, then PASS.
- [ ] **Step 3: Commit** `feat(merge-stack): merge a slice, retarget the next`.

### Task 5: `next`, `wait` and the command loop

**Files:**
- Create: `runtime/merge-stack/next.mjs`, `runtime/merge-stack/wait.mjs`
- Modify: `runtime/merge-stack/cli.mjs` (add `next <url|!N> [--accept-drop]` and `wait <url|!N> <iid> <sha>`)
- Modify: `commands/merge-stack.md` (the run loop)
- Test: `scripts/__tests__/merge-stack/next.test.ts`, `wait.test.ts`, plus new cases in `cli.test.ts`

**Interfaces:**
- Produces: `next(ctx: { gitlab, repoRoot, umbrellaIid, webBase, acceptDrop, now?, sleep? }) → Step`. The step's `kind` is `pause-drafts | handover | wait | done-slices`. In this slice, `done-slices` ends the run when every slice is merged: `Every slice is merged into <feature>; the wipe MR and the umbrella come next (not available yet).` Slice 3 replaces it with the umbrella stage.
- Produces: `waitForPipeline(gitlab, iid, sha, { intervalMs = 30000, windowMs = 540000 }) → { status: "success" | "red" | "still-running", pipelineId }`.
- Produces: `waitStep(...)`, which gives `{ kind: "pipeline", status, message }`. `still-running` says `Still running on !<iid> (<sha8>); run next.`

- [ ] **Step 1: Write the failing tests** by porting the original `next.test.mjs` cases except the fixing and umbrella ones. The port must include `a slice that lands with different contents hands over` (the tree check) and `a push during the restack is a lease hand-over`. Add:
  - `a red pipeline is a hand-over in this slice`.
  - `a conflict on restack is a hand-over in this slice`.
  - `a canceled or skipped slice pipeline is a hand-over`.
  - `no pipeline 61 minutes after the push is a hand-over; 59 minutes waits`.
  - `wait returns still-running after its window` (fake clock).
  - `the record is created on the first next, not on preflight`.
  - `a crash after merge runs the tree check on resume`.
  - `--accept-drop reaches reconcile`.
- [ ] **Step 2: Run** them, then **implement**, then **run** them again. Expected: FAIL, then PASS.
- [ ] **Step 3: Update `commands/merge-stack.md`**. Replace slice 1's "not available yet" line with the run loop from the original SKILL.md:
  - Call `next` and act on `kind`.
  - On `wait`, run `wait` with the Bash tool's `run_in_background`, say in one line what is waited on, and end the turn. Whatever the result says, call `next` again.
  - On `handover`, print the message and stop. When the hand-over names dropped commits, tell the operator that re-running with `--accept-drop` adopts their push.
  - Never chain `sleep` with a command.
  - A CLI exit of 1 or 2 with no JSON step (for example a GitLab 5xx: `api` exits 2) is a hand-over. Print the stderr line and say that re-running `/hitl:merge-stack` resumes the run.
  - A `--dry-run` while a run record exists prints `A run is in progress (record on !<N>)`, lists the writes already recorded, and plans only what remains. Test: `cli.test.ts` `dry run during a run lists recorded writes and plans the rest`.
- [ ] **Step 4: Run the gates**: `pnpm test` and `pnpm format:check`. Expected: green.
- [ ] **Step 5: Commit** `feat(merge-stack): merge every slice bottom up`.

## Review decisions

- Task 4 (implementer, clarification): the test `hands over after 3 refusals with GitLab's message` is read with the Global Constraint "retried up to 3 times, 20 s apart": the first merge and its three retries are refused (four merge calls, three 20 s waits), then the hand-over names GitLab's message.
- Task 2 (implementer, clarification): `fakeClient.ts` already had notes create, update and list from slice 1, so Task 2 needed no change to it.
