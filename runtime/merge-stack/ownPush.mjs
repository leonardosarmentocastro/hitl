// /hitl:merge-stack — a fix or a resolution the run pushes. It is saved in the run record as
// `pendingPush` before the push, so a failure between the push and its record cannot make the
// run's own push look like an operator's on a re-run: `next` finishes recording a pending push
// whose head is on origin (and drops one that is not). Its MR notes are queued in `notesDue`
// and listed as `note` writes only once posted.

import { contains, fingerprint, git, perCommitPatchIds } from "./git.mjs";
import { featureResolved } from "./umbrella.mjs";

const iso = (now) => new Date(now()).toISOString();

/** Record the pushed `record.pendingPush`: its counts, its listing, its notes queued. */
export function finishPush(dir, stack, record, now) {
  const p = record.pendingPush;
  const feature = stack.umbrella.source;
  record.pushed[p.branch] = p.head;
  record.pushedAt ??= {};
  record.pushedAt[p.branch] = p.at;
  const snap = p.branch === feature ? record.baseline.feature : record.baseline.slices[p.branch];
  if (p.kind === "fix") {
    record.attempts ??= {};
    record.fixes ??= [];
    record.attempts[p.key] = p.n;
    record.fixes.push(p.fix);
    // The fix is now part of the branch's own change: a later restack of it is checked against it.
    if (snap?.fork && contains(dir, snap.fork, p.head)) {
      snap.fingerprint = fingerprint(dir, snap.fork, p.head);
      snap.patchIds = perCommitPatchIds(dir, snap.fork, p.head);
    }
    const u = p.branch === feature ? record.umbrella : null;
    if (u) {
      // A head the run fixed, not the one it rebased: its own pipeline gates it.
      Object.assign(u, {
        F: p.head,
        rebased: false,
        preWipeGreen: false,
        created: null,
        seenAt: p.at,
      });
      if (u.fingerprint !== null && u.B) u.fingerprint = fingerprint(dir, u.B, p.head);
    }
  } else {
    const fp = fingerprint(dir, p.onto, p.head);
    if (p.place === "umbrella") {
      featureResolved(record, p.head, p.onto, fp, now);
    } else if (snap) {
      Object.assign(snap, { fork: p.onto, fingerprint: fp, patchIds: p.ids });
    }
    record.resolved ??= [];
    record.resolved.push(...p.done);
    record.rebaseInProgress = null;
  }
  record.notesDue = [...(record.notesDue ?? []), ...p.notes];
  record.pendingPush = null;
}

/** Post the queued notes, each listed as a `note` write (and saved) once GitLab took it. */
export async function postNotes(gitlab, record, save, now) {
  while ((record.notesDue ?? []).length > 0) {
    const { iid, branch, body } = record.notesDue[0];
    await gitlab.createNote(iid, body);
    record.notesDue.shift();
    record.writes.push({ kind: "note", iid, branch, detail: body, at: iso(now) });
    await save();
  }
}

/**
 * A re-run's start: finish recording a pending push origin holds (else drop it), then post the
 * queued notes. @returns {Promise<boolean>} whether the record changed (and was saved)
 */
export async function settlePushes(gitlab, dir, stack, record, save, now) {
  const p = record.pendingPush;
  if (p) {
    const ref = `origin/${p.branch}^{commit}`;
    const head = git(dir, ["rev-parse", "--verify", "--quiet", ref], { allowFail: true }).stdout;
    if (head.trim() === p.head) finishPush(dir, stack, record, now);
    else record.pendingPush = null;
    await save();
  }
  const due = (record.notesDue ?? []).length > 0;
  await postNotes(gitlab, record, save, now);
  return Boolean(p) || due;
}
