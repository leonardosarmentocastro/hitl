// /hitl:merge-stack — step 1 of a run: restack the whole stack on the base, once, before the
// first merge, and prove each branch's own change survived it.
//
// Each branch is rebased with `--onto <parent's current head> <its baseline fork point>`. The
// fork point comes from the run record's baseline, never from the branch's current merge-base,
// so a restack interrupted halfway resumes without replaying a parent's old commits, and a slice
// that branched before its parent's last commit picks it up. Each push moves the branch's
// recorded fork to the parent head it now sits on.
//
// A branch whose head is not the one the record expects was pushed outside the run (after a
// hand-over). Before it is re-baselined its per-commit patch-ids are compared with the
// baseline's: a commit whose id disappeared is a hand-over naming it, unless the operator passed
// `--accept-drop`, which re-baselines and records the commits as an `accept-drop` write.
//
// All refs are read as `origin/<branch>` in the worktree, as last fetched.

import {
  contains,
  fingerprint,
  forkPoint,
  git,
  headOf,
  perCommitPatchIds,
  treeOf,
  unmergedFiles,
} from "./git.mjs";

const short = (sha) => sha.slice(0, 8);

/** The feature branch, then each open slice, with the branch it sits on. */
export function chainOf(stack) {
  const feature = stack.umbrella.source;
  const links = [{ branch: feature, parent: stack.umbrella.target, iid: "feature" }];
  let parent = feature;
  for (const slice of stack.slices) {
    if (slice.state !== "opened") continue;
    links.push({ branch: slice.source, parent, iid: slice.iid });
    parent = slice.source;
  }
  return links;
}

const remote = (dir, branch) => headOf(dir, `origin/${branch}`);

/** `{ head, fork, fingerprint, patchIds }` of `head` sitting on `parentHead`. */
function snapAt(dir, head, parentHead) {
  const fork = forkPoint(dir, head, parentHead);
  return {
    head,
    fork,
    fingerprint: fingerprint(dir, fork, head),
    patchIds: perCommitPatchIds(dir, fork, head),
  };
}

/**
 * Each open slice sits on its parent's head; the lowest one, when the slice below it was merged
 * before the run and it still holds that slice's head, sits on that head, so its baseline holds
 * only its own commits, not the merged slice's (the feature branch holds those as one squash).
 * The merged slice's head must be a local commit (`ensureCommit`).
 * @returns {import("./runRecord.mjs").RunRecord["baseline"]}
 */
export function baseline(dir, stack) {
  const [featureLink, ...slices] = chainOf(stack);
  const base = remote(dir, featureLink.parent);
  const out = { base, feature: snapAt(dir, remote(dir, featureLink.branch), base), slices: {} };
  const below = stack.slices.filter((s) => s.state === "merged").at(-1);
  for (const [i, { branch, parent }] of slices.entries()) {
    const head = remote(dir, branch);
    const onMerged = i === 0 && below?.sha && contains(dir, below.sha, head);
    out.slices[branch] = snapAt(dir, head, onMerged ? below.sha : remote(dir, parent));
  }
  return out;
}

export function needsRestack(dir, stack) {
  return chainOf(stack).some(
    ({ branch, parent }) => !contains(dir, remote(dir, parent), remote(dir, branch)),
  );
}

export const snapOf = (record, link) =>
  link.iid === "feature" ? record.baseline.feature : record.baseline.slices[link.branch];

function setSnap(record, link, snap) {
  if (link.iid === "feature") record.baseline.feature = snap;
  else record.baseline.slices[link.branch] = snap;
}

/** The head the record expects a branch at: what the run last pushed, else its baseline. */
export const expectedHead = (record, link) =>
  record.pushed[link.branch] ?? snapOf(record, link)?.head;

/** The commits after `fork` up to `head` whose patch-id is in `ids`, oldest first. */
function commitsWith(dir, fork, head, ids) {
  let shas;
  try {
    shas = git(dir, ["rev-list", "--reverse", "--no-merges", `${fork}..${head}`])
      .stdout.split("\n")
      .filter(Boolean);
  } catch {
    return ids.map((id) => ({ sha: null, subject: `patch-id ${id.slice(0, 12)}` }));
  }
  const out = [];
  for (const sha of shas) {
    if (!ids.includes(fingerprint(dir, `${sha}^`, sha))) continue;
    const subject = git(dir, ["log", "-1", "--format=%s", sha]).stdout.trim();
    out.push({ sha, subject });
  }
  return out;
}

const iso = (now) => new Date(now()).toISOString();

/**
 * Branches changed outside the run: on their parent's current head (or on their recorded fork,
 * when the run restacked the parent since) and keeping every commit, re-baselined with a
 * `rebaseline` write; off both, a fault; missing a commit, `dropped`
 * (with `acceptDrop`: re-baselined with an `accept-drop` write naming the commits).
 * @param {{ acceptDrop?: boolean; now?: () => number }} [options]
 * @returns {null | { kind: "fault"; branch: string; detail: string }
 *   | { kind: "dropped"; branch: string; commits: { sha: string; subject: string }[] }}
 */
export function reconcile(dir, links, record, heads, { acceptDrop = false, now = Date.now } = {}) {
  for (const link of links) {
    const fetched = heads[link.branch];
    const expected = expectedHead(record, link);
    if (expected === undefined || fetched === expected) continue;
    const old = snapOf(record, link);
    // On its parent's current head, or still on the head it forked from as recorded: the run
    // may have restacked the parent since, and the restack replays the branch from that fork.
    let parentHead = heads[link.parent];
    if (!contains(dir, parentHead, fetched)) {
      if (!old?.fork || !contains(dir, old.fork, fetched)) {
        return {
          kind: "fault",
          branch: link.branch,
          detail: `${link.branch} was changed but is not on ${link.parent}`,
        };
      }
      parentHead = old.fork;
    }
    const next = snapAt(dir, fetched, parentHead);
    const missing = (old.patchIds ?? []).filter((id) => !next.patchIds.includes(id));
    let write;
    if (missing.length > 0) {
      const commits = commitsWith(dir, old.fork, expected, missing);
      if (!acceptDrop) return { kind: "dropped", branch: link.branch, commits };
      const named = commits.map((c) => `${c.sha ? short(c.sha) : "?"} ${c.subject}`).join("; ");
      write = {
        kind: "accept-drop",
        branch: link.branch,
        detail: `the operator's push ${short(expected)} → ${short(fetched)} dropped ${named} (adopted with --accept-drop)`,
        at: iso(now),
      };
    } else {
      write = {
        kind: "rebaseline",
        branch: link.branch,
        detail: `changed outside the run: ${short(expected)} → ${short(fetched)}`,
        at: iso(now),
      };
    }
    setSnap(record, link, next);
    delete record.pushed[link.branch];
    record.writes.push(write);
  }
  return null;
}

/**
 * Rebase the commits after `upstream` up to `head` onto `onto`, detached. A conflict is reported
 * with its files, and aborted unless `keep` (left in progress for resolving).
 * @param {{ keep?: boolean }} [options]
 * @returns {{ kind: "ok"; head: string } | { kind: "conflict"; files: string[] }}
 */
export function rebaseOnto(dir, head, onto, upstream, { keep = false } = {}) {
  git(dir, ["checkout", "--quiet", "--detach", head]);
  const res = git(dir, ["rebase", "--quiet", "--onto", onto, upstream], { allowFail: true });
  if (res.code === 0) return { kind: "ok", head: headOf(dir, "HEAD") };
  const files = unmergedFiles(dir);
  if (files.length === 0 || !keep) git(dir, ["rebase", "--abort"], { allowFail: true });
  if (files.length === 0) {
    throw new Error(`git rebase --onto ${onto} ${upstream} failed: ${res.stderr.trim()}`);
  }
  return { kind: "conflict", files };
}

/**
 * Push `sha` to `branch`, only if origin still has it at `expected`.
 * @returns {null | { kind: "lease"; branch: string } | { kind: "refused"; branch: string; detail: string }}
 *   null when pushed; `lease` when the lease refused (someone else pushed); `refused` when the
 *   remote declined it (a hook or push rule), with what the remote said.
 */
export function pushWithLease(dir, branch, expected, sha) {
  const res = git(
    dir,
    [
      "push",
      "--quiet",
      `--force-with-lease=${branch}:${expected}`,
      "origin",
      `${sha}:refs/heads/${branch}`,
    ],
    { allowFail: true },
  );
  if (res.code === 0) return null;
  if (/\[remote rejected\]/.test(res.stderr)) {
    const said = res.stderr
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("remote:") || l.includes("[remote rejected]"))
      .map((l) => l.replace(/^remote:\s*/, ""))
      .filter(Boolean);
    return { kind: "refused", branch, detail: said.join("; ") };
  }
  if (/stale info|rejected/.test(res.stderr)) return { kind: "lease", branch };
  throw new Error(`git push to ${branch} failed: ${res.stderr.trim()}`);
}

/**
 * A conflict left in progress for resolving, as the step `next` and `continue` return. `iid` is
 * the MR the resolution's note goes on (the umbrella's for the feature branch); `ontoName` names
 * what the branch is replayed onto.
 */
export const conflictStep = ({ branch, files, iid, ontoName }, dir, message) => ({
  kind: "conflict",
  message:
    message ??
    `restacking ${branch} onto ${ontoName} conflicts in ${files.join(", ")}. Resolve them in ${dir}, then run continue.`,
  branch,
  files,
  worktree: dir,
  iid,
});

/**
 * What the index stages outside the conflicted `files` at a stopped rebase, as
 * `{ <path>: "<status> <mode> <blob>" }`: the replayed commit's own changes. `continue` refuses
 * any staged path that differs from what was recorded at the stop.
 */
export function stagedOutside(dir, files) {
  const out = git(dir, ["diff", "--cached", "--raw", "--no-renames", "-z", "HEAD"]).stdout;
  const parts = out.split("\0");
  const staged = {};
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [, , mode, , blob, status] = parts[i].split(/[: ]/);
    const path = parts[i + 1];
    if (!files.includes(path)) staged[path] = `${status} ${mode} ${blob}`;
  }
  return staged;
}

/**
 * Record a rebase stopped on a conflict (saved before returning), and the step for it. `place`
 * is where it stopped: `restack` (step 1), `slice` (a slice's restack after a fix below it) or
 * `umbrella` (the feature branch onto a moved base). The patch-ids of the commits it replays are
 * kept: `continue` lets only the resolved ones differ.
 */
export async function leaveConflict({ dir, record, save }, conflict) {
  const { branch, onto, from, upstream, files, iid, ontoName, place } = conflict;
  const patchIds = perCommitPatchIds(dir, upstream, from);
  const staged = stagedOutside(dir, files);
  record.rebaseInProgress = {
    branch,
    onto,
    from,
    upstream,
    files,
    iid,
    ontoName,
    place,
    patchIds,
    staged,
  };
  await save();
  return conflictStep(conflict, dir);
}

/**
 * Restack the feature branch on the base and each open slice on the one below, bottom up,
 * saving each push into `record` (and through `onPushed`). Every branch must still match its
 * baseline fingerprint (a resolved branch's is its resolved change, set by `continue`). A
 * conflict is aborted and reported, or with `keepConflict` left in progress in `dir`.
 * Hooks: `acceptDrop`, `keepConflict`, `now`, `onPushed`; for tests `stopAfter` (stop after that
 * many branches) and `beforePush`.
 * @returns {Promise<
 *   | { kind: "ok"; t0: string; pushed: string[] }
 *   | { kind: "conflict"; branch: string; files: string[]; onto: string; from: string;
 *       upstream: string }
 *   | { kind: "fault"; branch: string; detail: string }
 *   | { kind: "dropped"; branch: string; commits: { sha: string; subject: string }[] }
 *   | { kind: "lease"; branch: string }
 *   | { kind: "refused"; branch: string; detail: string }
 *   | { kind: "stopped"; pushed: string[] }>}
 */
export async function restackAll(dir, stack, record, hooks = {}) {
  const { stopAfter, beforePush, onPushed, acceptDrop = false, keepConflict = false } = hooks;
  const { now = Date.now } = hooks;
  const links = chainOf(stack);
  const heads = { [links[0].parent]: remote(dir, links[0].parent) };
  for (const { branch } of links) heads[branch] = remote(dir, branch);

  const changed = reconcile(dir, links, record, heads, { acceptDrop, now });
  if (changed) return changed;

  const pushed = [];
  for (const [i, link] of links.entries()) {
    const { branch, parent } = link;
    const from = heads[branch];
    if (!contains(dir, heads[parent], from)) {
      const base = snapOf(record, link);
      const res = rebaseOnto(dir, from, heads[parent], base.fork, { keep: keepConflict });
      if (res.kind === "conflict") {
        return { ...res, branch, onto: heads[parent], from, upstream: base.fork };
      }
      const fp = fingerprint(dir, forkPoint(dir, res.head, heads[parent]), res.head);
      if (fp !== base.fingerprint) {
        return {
          kind: "fault",
          branch,
          detail: `${branch}'s own change is not the same after the restack (fingerprint ${base.fingerprint.slice(0, 12) || "empty"} became ${fp.slice(0, 12) || "empty"})`,
        };
      }
      await beforePush?.(branch);
      const refused = pushWithLease(dir, branch, from, res.head);
      if (refused) return refused;
      heads[branch] = res.head;
      record.pushed[branch] = res.head;
      // It now forks from its parent's current head: a later restack replays only its own
      // commits from there.
      base.fork = heads[parent];
      pushed.push(branch);
      await onPushed?.(branch);
    }
    if (stopAfter !== undefined && i + 1 >= stopAfter) return { kind: "stopped", pushed };
  }
  const top = links[links.length - 1].branch;
  return { kind: "ok", t0: treeOf(dir, heads[top]), pushed };
}
