# merge-stack — slice 3: The wipe MR, the umbrella and the proof Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Owns:** finishing a run. This slice merges the wipe MR (its one commit carried over, marked ready, docs-only checked), gates and merges the umbrella into the base, runs the final check, and posts the proof, with the notification on done, failed and hand-over.

**Reviewed:** round 1 (2026-11-29) · round 2 (2026-11-29).

**Goal:** After the last slice merges, the run merges the wipe MR and the umbrella. It then prints, and posts on the umbrella, a proof that ends in `done`, `done with explanation` or `failed`.

**Architecture:** Two modules: `wipe.mjs`, which is new, and `umbrella.mjs`, ported from the original along with `finalCheck.mjs`. `next` calls them in place of slice 2's `done-slices` step.

**Tech Stack:** as slice 2.

**Spec:** `docs/superpowers/specs/2026-11-29-merge-stack-design.md`

## Global Constraints

- All of slice 1's and slice 2's Global Constraints.
- The wipe MR gets no pipeline wait (its commit says `[skip ci]`) and no fix attempts.
- The umbrella gate, which is the operator's call:
  - Before the wipe merges, the umbrella's pipeline must be green on the feature head.
  - After the wipe merges, that green stands only if `git diff --name-only <pre-wipe head> <feature head>` lists only paths under `docs/superpowers/`. Anything else is a hand-over.
- A feature branch rebased onto a moved base needs a fresh umbrella pipeline. Forwarded from spec review: GitLab gives a `[skip ci]` head a `skipped` pipeline, not none. So on this rebased head only, no pipeline or a `skipped` one for its SHA 2 minutes after the push counts as "none", and the command creates a branch pipeline with `POST /projects/:p/pipeline?ref=<feature branch>` (`[skip ci]` does not apply to it, and it needs no merge-request pipeline config), using `api(..., { allow: [400] })`. A 400 is a hand-over naming GitLab's message. The new pipeline is recorded as a `create-pipeline` write. When several pipelines exist for one SHA, the newest one gates. A created pipeline that is itself skipped is a hand-over: `Hand over: GitLab skipped the pipeline created for <sha8> on !<N>; start one in GitLab, then re-run.` In the fake, that endpoint is marked as an assumption not seen in a real response.
- The record's `writes.kind` gains `create-pipeline` in this slice.
- Notifications are sent from the command text with Claude's `PushNotification` tool (load it with ToolSearch `select:PushNotification`). If it is unavailable or the send fails, the terminal message is enough: never retry it.

## Review Focus

- A feature whose wipe MR was already merged in an earlier, crashed run → skip straight to the umbrella (Task 1).
- The docs set changed after the wipe was built: the carried commit leaves a file under `docs/superpowers/` → hand-over (Task 1).
- A stack with no wipe MR (a feature that had no docs) → the umbrella's pipeline on its current head gates as usual (Task 2).
- Another commit lands on the base while the umbrella merges → `done with explanation`, listing it (Task 2).
- The umbrella was merged by hand before the run reached it → the run reports it and runs the final check if the record allows (the original's `mergedOutsideRun`) (Task 2).

---

### Task 1: The wipe MR

**Files:**
- Create: `runtime/merge-stack/wipe.mjs`
- Modify: `runtime/merge-stack/gitlab.mjs` (`markReady(iid)`: a `PUT` whose `title` is the current title with GitLab's draft prefix removed. Reuse the draft rule from `runtime/pr/gitlab.mjs` (`GITLAB_DRAFT`) by copying the regex and citing its source in a comment.)
- Modify: the fake server and `fakeClient.ts`.
- Test: `scripts/__tests__/merge-stack/wipe.test.ts`

**Interfaces:**
- Consumes: slice 2's `rebaseOnto`, `pushWithLease`, `retargetNext`, `mergeSlice` and the record's `writes`.
- Produces: `wipeStep(ctx, stack, record) → { kind: "merged" } | Step(handover)`. The steps, in order:
  1. Carry over the one commit with `rebaseOnto(dir, wipeHead, featureHead, wipeHead^)`.
  2. Check that the result deletes only paths under `docs/superpowers/` and that no file is left under `docs/superpowers/` in its tree.
  3. Push with lease.
  4. Retarget the MR to the feature branch.
  5. Mark it ready, recording an `undraft` write.
  6. Merge it.
  7. Run the tree check.

  A wipe already merged returns `{ kind: "merged" }` without writing. The pre-wipe feature head is saved in the record as `record.preWipe` before step 6.

- [ ] **Step 1: Write the failing tests**:
  - `carries the one wipe commit onto a restacked feature branch`. The wipe was built on slice N's head from before the restack, and the result's parent is the current feature head.
  - `hands over when the carried commit touches a file outside docs/superpowers/`.
  - `hands over when a docs file is left`.
  - `marks the wipe ready and records it`.
  - `skips an already merged wipe`.
  - `a wipe with a skipped or absent pipeline merges without a wait step`.
- [ ] **Step 2: Run** the tests, **implement**, and **run** them again. Expected: FAIL, then PASS.
- [ ] **Step 3: Commit** `feat(merge-stack): merge the wipe MR`.

### Task 2: The umbrella and the final check

**Files:**
- Create: `runtime/merge-stack/umbrella.mjs`, `runtime/merge-stack/finalCheck.mjs`, both ports.
- Modify: `runtime/merge-stack/next.mjs` (after the slices: umbrella pipeline green on the pre-wipe head → `wipeStep` → umbrella gate → merge → final check), `runtime/merge-stack/proof.mjs` (final-check lines), `runtime/merge-stack/gitlab.mjs` (`createPipeline(ref) → { status, json }`)
- Test: `scripts/__tests__/merge-stack/umbrella.test.ts`, `finalCheck.test.ts`

**Interfaces:**
- Produces: `umbrellaStep(ctx, stack, record) → Step`, where `kind` is `wait | handover | done | failed`. The port drops the original's `fatherResolved` conflict path: that path is slice 4's, and a conflict here is a hand-over.
- Produces: `finalCheck(dir, { F, B, M }) → { outcome: "done" | "done-with-explanation" | "failed", landed: string[], differing: string[] }`, a port.

- [ ] **Step 1: Write the failing tests** by porting the original `umbrella.test.ts` and `finalCheck.test.ts`, without the conflict-resolution cases. Add:
  - `waits for the umbrella's green before the wipe merges`.
  - `the pre-wipe green stands after a docs-only wipe`.
  - `a wipe that changed code outside docs is a hand-over at the gate`.
  - `no wipe MR: the umbrella's own pipeline gates`.
  - `a base that moved: rebase, fingerprint check, then a fresh pipeline is created when none appears in 2 minutes`.
  - `a rebased feature head whose commit says [skip ci] and whose pipeline is skipped gets a created pipeline`: the fake returns a `skipped` pipeline for the pushed SHA.
  - `a created pipeline that is skipped too is a hand-over`.
  - `GitLab refusing to create the pipeline (400 "No stages / jobs") is a hand-over naming its message`.
  - `with two pipelines for one SHA, the newest gates`.
  - `a lost file gives failed, naming the file and the merge commit to revert`.
- [ ] **Step 2: Run** the tests, **implement**, and **run** them again. Expected: FAIL, then PASS.
- [ ] **Step 3: Commit** `feat(merge-stack): merge the umbrella with a final check`.

### Task 3: The command finishes the run

**Files:**
- Modify: `commands/merge-stack.md` (add `done`, `failed`, `Notify`)
- Modify: `scripts/__fixtures__/merge-stack/dry-run.md`, `stack.json` (a stack with a wipe MR; the dry run now ends at the plan, which includes the wipe and the umbrella writes)

- [ ] **Step 1: Add the done, failed and notification sections to the command.**
  - `done`: print the message in full (it is the proof) and notify `merge-stack: !<N> merged into <base> — proof on the MR`.
  - `failed`: print the message, notify `merge-stack FAILED its final check on !<N> — see the session`, and never revert.
  - On a hand-over, notify `merge-stack needs you: <first line>`. A CLI exit of 1 or 2 with no JSON step counts as a hand-over too: notify `merge-stack needs you: <the stderr line>`.

  Port the wording from the original SKILL.md's `done`, `failed` and Notify sections.
- [ ] **Step 2: Dry run** by the fixture procedure. Expected: the plan names the wipe merge before the umbrella merge.
- [ ] **Step 3: Run the gates**: `pnpm test` and `pnpm format:check`. Expected: green.
- [ ] **Step 4: Commit** `feat(merge-stack): finish the run with the proof`.
