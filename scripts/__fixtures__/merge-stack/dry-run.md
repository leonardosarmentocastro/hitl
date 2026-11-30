# `/hitl:merge-stack` — manual dry run

Proves the command's text on a fixture, as `AGENTS.md` asks of prompts. It lives here, not
under `.claude/fixtures/`, because that folder is rendered from `templates/` and this command
is plugin-only.

The fixture `stack.json` is a fake GitLab state: umbrella `!3` (`feat/demo` → `main`), slices
`!1` and `!2`, the draft wipe MR `!4` (`feat/demo-wipe`), every MR approved, squash
`default_on`, only `main` protected, and the project's approval settings unreadable (403).

From the repository root, with the plugin root `$PLUGIN` (this checkout):

```bash
PLUGIN=$PWD
W=$(mktemp -d)
cp scripts/__fixtures__/merge-stack/stack.json "$W/state.json"
node scripts/__fixtures__/fake-gitlab/server.mjs --state "$W/state.json" --log "$W/requests.log" > "$W/port" &
sleep 1; PORT=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8").split("\n")[0]).port)' "$W/port")
git init -q -b main "$W/repo" && git -C "$W/repo" remote add origin "http://127.0.0.1:$PORT/g/r.git"
git -C "$W/repo" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main
export GITLAB_URL="http://127.0.0.1:$PORT" GITLAB_TOKEN=glpat-dry-run HITL_HOME="$W/hitl-home"
printf 'none\n' > "$W/gates.md"
node "$PLUGIN/runtime/memory.mjs" write --repo "$W/repo" --name gates --type gates --description "The local gates for this project" --body-file "$W/gates.md"
cd "$W/repo"
```

(`none` is the answer "this repository has no gates", the doctrine's *Confirming gates*. The
fake is not a git server, so the base branch is set locally rather than asked of the remote.)

Then follow `commands/merge-stack.md` for `/hitl:merge-stack !3 --dry-run`, with
`CLAUDE_PLUGIN_ROOT=$PLUGIN`.

Expected:

- The context step exits 0, `Host: gitlab`; the token is set.
- `preflight '!3' --dry-run` prints `kind: "plan"`. Its message lists slices `!1` and `!2`,
  `wipe: !4 (feat/demo-wipe) opened, draft`, `approval reset on push: unverified (the token
  cannot read it)`, then `Writes a run would make:`, with
  `retarget: !2 (feat/demo-slice-2) to feat/demo` after `merge: !1 (feat/demo-slice-1) into
  feat/demo`, `restack the wipe commit onto feat/demo`, then `retarget: !4 (feat/demo-wipe)
  to feat/demo` before `mark !4 ready`, and `merge !4` before `merge: !3 (feat/demo) into
  main`; the plan ends with `comment: proof (update of the run record) on !3`.
- `$W/requests.log` holds only `GET` lines, and nothing printed contains `glpat-dry-run`.
- Without `--dry-run` (`/hitl:merge-stack !3`): `next '!3'` passes the preflight, then, before
  it reads the run record, exits 1 with no JSON step and a stderr line starting
  `merge-stack: git worktree add`, because the fake is not a git server and `$W/repo` has no
  commits. Per the command's run loop this is a
  hand-over: the stderr line is printed with "re-running `/hitl:merge-stack` resumes the run",
  and the loop stops. `$W/requests.log` still holds only `GET` lines: no note was created.
  Per the command's Notify section it notifies `merge-stack needs you: <the stderr line>`
  (or, with no `PushNotification` tool, the printed message is enough).
  (The loop past this point — `wait`, the slice merges, the wipe MR, the umbrella, `done` and
  `failed` — is covered by `next.test.ts`, `wipe.test.ts` and `umbrella.test.ts` over a real git
  origin.)

Stop the server afterwards (`kill %1`).
