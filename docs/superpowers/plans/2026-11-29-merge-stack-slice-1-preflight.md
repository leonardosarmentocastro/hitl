# merge-stack — slice 1: Preflight and dry run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Owns:** reading and validating a hitl stack on GitLab — `/hitl:merge-stack <url|!N> [--dry-run]` reads the umbrella, its slices, the wipe MR and the project facts, and prints the plan or the reason it cannot run, writing nothing.

**Reviewed:** round 1 (2026-11-29) · round 2 (2026-11-29).

**Goal:** The operator types `/hitl:merge-stack !42 --dry-run` in a plugin-mode GitLab repository and sees either the merge plan (slices, what is merged, the writes a run would make) or one precise reason it cannot run.

**Architecture:** A dependency-free Node CLI under `runtime/merge-stack/` (ported from the operator's original at `/home/dev/Downloads/merge-stack-for-hitl/code/scripts/merge-stack/`, read it as a reference, never import from it) prints one JSON step per call; `commands/merge-stack.md` drives it. GitLab is reached through the plugin's own `runtime/pr/gitlab.mjs` (`api`, `paged`) and `runtime/pr/host.mjs` (`resolveHost`). Logic modules take an injected `gitlab` client so tests run in-process against a fake; the real client is tested over HTTP against the existing fake server.

**Tech Stack:** Node ESM (`.mjs`), built-in `fetch`, vitest (TS tests), the fake GitLab server at `scripts/__fixtures__/fake-gitlab/server.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-29-merge-stack-design.md`

## Global Constraints

- Plugin-only: no file under `templates/`, nothing added to `pluginFiles()`; `runtime/merge-stack/` and `commands/merge-stack.md` are hand-written like `runtime/context.mjs` and `commands/cleanup.md`.
- Forwarded item 1, closed: `plugin-drift.test.ts` covers only `pluginFiles()`, `old-paths.test.ts` picks up the new command by itself, and `scripts/release.mjs` has no file list (a `feat/` branch gives a minor release). No wiring is needed.
- The wipe MR is found with the command's own `listMrs` (exact `source_branch`, `state: all`), not the PR shim's `list`. The shim filters by prefix and runs as a separate process; the command needs exact-head lookups inside the same client.
- Scripts run on Node 20+ (the plugin's prerequisite): no API newer than Node 20.
- Zero dependencies. The token goes only in the `PRIVATE-TOKEN` header (via `api`), only to the API base `resolveHost` resolved; never printed on stdout or stderr.
- Every CLI call prints exactly one JSON object and a newline on stdout, exit 0, when it produced a step; every step has `kind` and `message`. Usage error or crash: one line on stderr, exit 1. A GitLab failure from `api`: exit 2 (its existing behaviour).
- The stack table is read as `/hitl:umbrella-pr` writes it: between `<!-- stack -->` and `<!-- /stack -->`, header `slice | title | PR` (case-insensitive; `MR` accepted for the third column), the PR cell `!N` or `—`.
- The command never edits an MR description.
- Tests: `scripts/__tests__/merge-stack/*.test.ts`; helpers: `scripts/__tests__/helpers/merge-stack/`. No test reads `docs/superpowers/`.
- Gates before the PR: `pnpm test`, `pnpm format:check` (Prettier, `printWidth: 100`; Markdown is not formatted).
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- An umbrella whose description has no `<!-- stack -->` block, or a hand-edited table with an extra column → a hand-over naming the problem, never a crash (Task 2 tests).
- A slice row with `—` (no MR yet) → a hand-over naming the slice (Task 2).
- The token absent, or the URL's project not the `origin` project → refused before any request (Task 1).
- A wipe MR closed earlier and reopened by hitl (one closed, one open on the same head) → the open one is used, no hand-over (Task 3).
- A project setting the token cannot read (403) → reported as unverified in the plan, not a hand-over (Task 3).

---

### Task 1: The GitLab client and the target

**Files:**
- Create: `runtime/merge-stack/gitlab.mjs`
- Modify: `scripts/__fixtures__/fake-gitlab/server.mjs` (the existing `GET .../merge_requests/:iid/approvals` route also returns `approved` from state, keeping `approved_by` for the PR shim's tests; add `GET /projects/:p` project record, `GET /projects/:p/protected_branches`, `GET /projects/:p/approvals` with an optional `403`, and notes list `GET .../merge_requests/:iid/notes`)
- Modify: `scripts/__tests__/helpers/gitlab.ts` (`GitlabState` gains `project?: Record<string, unknown>`, `protectedBranches?`, `projectApprovals?: Record<string, unknown> | "forbidden"`, `notes?: Record<string, Record<string, unknown>[]>`)
- Test: `scripts/__tests__/merge-stack/gitlab.test.ts`

**Interfaces:**
- Produces: `parseTarget(arg: string, originUrl: string | null, env): { apiBase, project, webBase, iid } | { error: string }`. It accepts `!N` (project from `origin`) or an MR URL `https://<host>/<group/project>/-/merge_requests/<N>`. A URL whose project differs from origin's is `{ error }`.
- Produces: `createGitlab({ apiBase, project, token })` returning `{ getMr(iid), getApprovals(iid) → { approved: boolean }, listMrs({ sourceBranch, state }), getProject() → { squashOption }, listProtectedBranches() → { name, allowForcePush }[], getProjectApprovals() → { resetOnPush: boolean } | null (null on 403), listNotes(iid) → { id, body }[], createNote(iid, body) → { id }, updateNote(iid, id, body) }`. Built on `api`/`paged` from `../pr/gitlab.mjs`.

- [ ] **Step 1: Write the failing tests**: `parseTarget` accepts `!12` and `https://gitlab.example/g/r/-/merge_requests/12` for origin `git@gitlab.example:g/r.git` (with `GITLAB_URL` set), refuses a URL for `g/other`, and refuses `12` (no `!`). Against the fake server, `createGitlab(...).getProjectApprovals()` returns `null` when the fake answers 403, and `getApprovals(5)` returns `{ approved: true }` from `{ approved: true }`. A request log check proves the `PRIVATE-TOKEN` header carries the token and that no stdout/stderr ever contains it.
- [ ] **Step 2: Run** `pnpm vitest run scripts/__tests__/merge-stack/gitlab.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `runtime/merge-stack/gitlab.mjs` and the fake's new routes. `getApprovals` reads `/merge_requests/:iid/approvals` field `approved` (GitLab's approval-rule state). `getProject` maps `squash_option`. `getProjectApprovals` uses `api(..., { allow: [403] })`.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(merge-stack): GitLab client and target parsing`.

### Task 2: The stack table

**Files:**
- Create: `runtime/merge-stack/stackTable.mjs`
- Test: `scripts/__tests__/merge-stack/stackTable.test.ts`

**Interfaces:**
- Produces: `parseStackTable(description: string): { rows: { slice: number; title: string; mr: number | null }[]; error: string | null }`. Port of the original `stackTable.mjs` with these changes: the header accepts `PR` or `MR` (case-insensitive), a `—` (or `-`) PR cell gives `mr: null`, and lines after the table inside the markers that do not start with `|` (the wipe line `/hitl:umbrella-pr` writes) are ignored.

- [ ] **Step 1: Write the failing tests**:
  - `reads the table /hitl:umbrella-pr writes`: the block from the handover template (`| slice | title | PR |`, `| 1 | Left nav | !12 |`, `| 2 | Banner | — |`, then `Required before merge: !15 removes the transient docs — merge it last. Fix-ups happen before it merges.`). It gives rows `[{slice:1,mr:12},{slice:2,mr:null}]` and `error: null`.
  - `accepts an MR header`.
  - `refuses a missing block` with the error `no <!-- stack --> table found in the umbrella description`.
  - `refuses a 4-cell row`.
  - `refuses slices out of order`.
  - `refuses a ref listed twice`.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** by porting `stackTable.mjs` with the three changes.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(merge-stack): read the stack table hitl writes`.

### Task 3: Reading the stack and preflight

**Files:**
- Create: `runtime/merge-stack/preflight.mjs`
- Create: `scripts/__tests__/helpers/merge-stack/fakeClient.ts`. This is an in-process fake of Task 1's client, starting with Task 1's methods only; later slices add methods.
- Test: `scripts/__tests__/merge-stack/preflight.test.ts`

**Interfaces:**
- Consumes: Task 1's client and Task 2's `parseStackTable`.
- Produces: `readStack(gitlab, umbrellaIid): Promise<Stack>`, where `Stack = { umbrella: Mr, slices: (Mr & { slice, title })[], merged: number, wipe: Mr | null, wipeProblem: string | null, missing: number[], facts: { squashOption: string, protectedBranches: string[], resetOnPush: boolean | null } }`. `Mr = { iid, source, target, state: "opened"|"merged"|"closed", draft, sha, approved, webUrl }`. A merged slice's `source` and `sha` come from its own MR record. The wipe is found with `listMrs({ sourceBranch: "<umbrella source>-wipe", state: "all" })`: closed ones are ignored; one open or one merged is `wipe`; two open, or only closed, sets `wipeProblem`.
- Produces: `preflightStep(stack: Stack, webBase: string): Step`, where `Step` is one of `{ kind: "plan" }`, `{ kind: "pause-drafts", drafts: { iid, url }[] }`, `{ kind: "handover" }`, each with `message`.

- [ ] **Step 1: Write the failing tests** (`preflight.test.ts`, using the fake client). The rules, in order, and each test's expectation:
  - `a row with no MR` → handover message `Hand over: slice 2 has no MR yet.`
  - `a broken chain`: slice 2 targets the feature branch while slice 1 is open → handover.
  - `merged slices not a prefix` → handover.
  - `a draft slice or umbrella` → `pause-drafts` listing it.
  - `a draft wipe MR does not pause`.
  - `an unapproved open slice, wipe MR or umbrella` → handover naming it.
  - `wipeProblem` → handover.
  - `squash_option "never"` → handover.
  - `a stack branch protected without force-push`, including a protected-branch wildcard such as `feat/*` → handover.
  - `resetOnPush true` → handover `Hand over: the project removes approvals when commits are added; a restack pushes every branch, so every merge would be refused.`
  - `resetOnPush null` → `plan`, whose message includes `approval reset on push: unverified (the token cannot read it)`.
  - `one closed and one open wipe` → `plan` uses the open one.
  - `a clean stack` → `plan`, listing each slice with its ref and state.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by porting the original `preflight.mjs` (`readStack`, `preflightStep`) and adding the wipe, facts and `missing` rules. The protected-branch match uses GitLab's wildcard rule: `*` matches any run of characters.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(merge-stack): preflight a hitl stack`.

### Task 4: The CLI and the dry run

**Files:**
- Create: `runtime/merge-stack/cli.mjs`, `runtime/merge-stack/dryRun.mjs`
- Test: `scripts/__tests__/merge-stack/cli.test.ts` (spawns the CLI against the fake server and a temp repo from `repoWithOrigin`)

**Interfaces:**
- Produces: `node runtime/merge-stack/cli.mjs preflight <url|!N> [--dry-run]`. It runs in the current directory's repository, reads `GITLAB_TOKEN` and `GITLAB_URL`, and prints `{ kind, message, stack }`. With `--dry-run` it also prints `writes: string[]` from `planWrites(stack)`, and the message ends with `Writes a run would make:` followed by those writes. Later slices register more commands in the same `COMMANDS` table, as the original does.
- Produces: `planWrites(stack): string[]`, a port of the original. It adds `mark !<wipe> ready`, `restack the wipe commit onto <feature>`, `merge !<wipe>` before the umbrella merge, and `create the run record note on !<umbrella>` first.

- [ ] **Step 1: Write the failing tests**:
  - `refuses without GITLAB_TOKEN`: exit 1, and the fake has no requests.
  - `refuses a URL for another project`: exit 1.
  - `prints a plan with the writes`: a 2-slice stack with a wipe. The writes are ordered so that the wipe merge comes before the umbrella merge.
  - `writes nothing on --dry-run`: the fake request log holds only GETs.
  - `never prints the token`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `cli.mjs` (port the original's argument parsing and `COMMANDS` shape, using `parseTarget` and `createGitlab`) and `dryRun.mjs`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(merge-stack): preflight and dry-run CLI`.

### Task 5: The command

**Files:**
- Create: `commands/merge-stack.md`
- Modify: `README.md` (one `/hitl:merge-stack` bullet next to `/hitl:cleanup`, saying it merges a stack on GitLab bottom up)
- Modify: `commands/help.md` (add `/hitl:merge-stack` to the hand-written "Plugin commands:" line)
- Create: `scripts/__fixtures__/merge-stack/dry-run.md`. It holds the manual dry-run procedure: start the fake server with `scripts/__fixtures__/merge-stack/stack.json`, make a repo whose origin is the fake, export `GITLAB_URL`/`GITLAB_TOKEN`, seed the project's gates first with `node runtime/memory.mjs write --repo <fixture repo> --name gates --type gates …` (the command the doctrine's *Confirming gates* gives, with "this repository has no gates"), then run `/hitl:merge-stack !3 --dry-run`. It lives here and not under `.claude/fixtures/`, because `.claude/fixtures/` is rendered from `templates/` and this command is plugin-only.
- Create: `scripts/__fixtures__/merge-stack/stack.json`

**Interfaces:**
- Consumes: Task 4's CLI.

- [ ] **Step 1: Write `commands/merge-stack.md`**:
  - Frontmatter: `description: Merge a hitl stack on GitLab bottom up: slices into the feature branch, then the wipe MR, then the umbrella, with a proof nothing was lost. Usage: /hitl:merge-stack <umbrella MR URL | !N> [--dry-run]`, `argument-hint: <umbrella MR URL | !N> [--dry-run]`.
  - Body, the context step first: `node "${CLAUDE_PLUGIN_ROOT}/runtime/context.mjs" --repo "$PWD" --plugin-root "${CLAUDE_PLUGIN_ROOT}" --require no-install,host,gates --format brief`, with the `no-backend`/`no-gates` handling copied from `commands/umbrella-pr.md`. For `installed`, print exactly `/hitl:merge-stack runs only where hitl is not installed: this repository has no merge-stack command of its own.` and stop.
  - A host that is not `gitlab`: print exactly `/hitl:merge-stack is for GitLab: on GitHub a stack merges in one click.` and stop.
  - Empty `GITLAB_TOKEN`: the brainstorming command's token message.
  - Then run `preflight <arg> --dry-run` and act on `plan` / `pause-drafts` / `handover`, as in the original SKILL.md's dry-run section. Without `--dry-run` this slice prints `Running a merge is not available yet: only --dry-run.` and stops; slice 2 replaces that line.
  - A "Never" section from the original: never approve, never edit a description, never touch an MR outside the stack.
- [ ] **Step 2: Dry run** the command by the procedure in `dry-run.md`. Expected: the plan lists 2 slices, the wipe and the writes. Record the output in the PR body's fold.
- [ ] **Step 3: Run the gates**: `pnpm test` and `pnpm format:check`. Expected: both green.
- [ ] **Step 4: Commit** `feat(merge-stack): /hitl:merge-stack command with --dry-run`.

## Review decisions

- Implementer, Task 1: the fake's project record lives in `GitlabState.projectRecord`, not
  `project`. `GitlabState.project` already holds the url-encoded project id the fake routes
  on, and the PR shim's tests set it; the field is renamed, the route and the client are as
  planned.
