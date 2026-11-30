// /hitl:merge-stack — the run record: one note on the umbrella MR that holds all of a run's
// state, so a crashed or interrupted run resumes from GitLab and nothing is kept on the
// operator's disk. The first `next` creates it; a dry run never writes it.
//
// Human lines go first, under the marker; the data sits in one fenced json block inside a
// collapsed `<details>`. A note without the marker is never a record.
//
// @typedef {{ head: string; fork: string; fingerprint: string; patchIds: string[] }} Snap
// @typedef {{ kind: "retarget" | "rebaseline" | "accept-drop" | "undraft" | "create-pipeline";
//   iid?: number;
//   branch?: string; detail: string; at: string }} Write
// @typedef {{
//   version: 1;
//   baseline: { base: string; feature: Snap; slices: Record<string, Snap> };
//   facts: { squashOption: string; protectedBranches: string[]; resetOnPush: boolean | null };
//   pushed: Record<string, string>;
//   pushedAt: Record<string, string>;
//   waitingSince?: Record<string, string>;
//   writes: Write[];
//   t0: string | null;
//   merges: { iid: number; head: string; commit: string | null; tree: string; ok: boolean;
//     restored?: boolean }[];
//   greens: string[];
//   preWipe?: string | null;
//   pendingPush?: null | object; // a fix or resolution saved before its push (`ownPush.mjs`)
//   notesDue?: { iid: number; branch: string; body: string }[]; // notes not yet posted
//   umbrella?: null | { F: string; B: string; fingerprint: string | null; rebased: boolean;
//     preWipeGreen: boolean; created: { id: number; sha: string } | null; seenAt: string;
//     M: string | null; outcome: "done" | "done-with-explanation" | "failed" | null;
//     landed: string[]; differing: string[]; mergedOutside?: boolean };
// }} RunRecord

export const MARKER = "<!-- hitl:merge-stack run-record v1 -->";

const DATA = /<details><summary>run data<\/summary>\s*```json\n([\s\S]*?)\n```/;

/** @returns {RunRecord} */
export function newRecord(baseline, facts) {
  return {
    version: 1,
    baseline,
    facts,
    pushed: {},
    pushedAt: {},
    waitingSince: {},
    writes: [],
    t0: null,
    merges: [],
    greens: [],
    preWipe: null,
    umbrella: null,
  };
}

/** @param {RunRecord} data @param {string[]} lines */
export function renderRecord(data, lines) {
  return [
    MARKER,
    ...lines,
    "",
    "<details><summary>run data</summary>",
    "",
    "```json",
    JSON.stringify(data, null, 2),
    "```",
    "",
    "</details>",
    "",
  ].join("\n");
}

/** @returns {RunRecord | null} */
export function parseRecord(body) {
  if (typeof body !== "string" || !body.startsWith(MARKER)) return null;
  const m = DATA.exec(body);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]);
    return data?.version === 1 ? data : null;
  } catch {
    return null;
  }
}

/**
 * The oldest note on `iid` that holds a run record and was written by the token's own user, or
 * null. A marker note by anyone else is not a record: any commenter could plant one.
 */
export async function loadRecord(gitlab, iid) {
  const { id: me } = await gitlab.getUser();
  if (me == null) return null;
  const notes = (await gitlab.listNotes(iid))
    .filter((n) => n.authorId === me)
    .sort((a, b) => a.id - b.id);
  for (const note of notes) {
    const data = parseRecord(note.body);
    if (data) return { noteId: note.id, data };
  }
  return null;
}

/** Create the record note, or update it in place. @returns {Promise<number>} its id */
export async function saveRecord(gitlab, iid, noteId, data, lines) {
  const body = renderRecord(data, lines);
  if (noteId != null) {
    await gitlab.updateNote(iid, noteId, body);
    return noteId;
  }
  return (await gitlab.createNote(iid, body)).id;
}
