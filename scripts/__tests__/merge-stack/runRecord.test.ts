// scripts/__tests__/merge-stack/runRecord.test.ts — the run record note on the umbrella.
import { describe, expect, it } from "vitest";
import { renderProof } from "../../../runtime/merge-stack/proof.mjs";
import {
  MARKER,
  loadRecord,
  newRecord,
  parseRecord,
  renderRecord,
  saveRecord,
} from "../../../runtime/merge-stack/runRecord.mjs";
import { fakeClient } from "../helpers/merge-stack/fakeClient";
import { threeSliceMrs } from "../helpers/merge-stack/threeSliceStack";

const snap = (c: string) => ({
  head: `${c}h`,
  fork: `${c}f`,
  fingerprint: `${c}p`,
  patchIds: [`${c}1`, `${c}2`],
});

const FACTS = { squashOption: "default_on", protectedBranches: ["main"], resetOnPush: null };

const record = (extra = {}) => ({
  ...newRecord({ base: "m0", feature: snap("f"), slices: { "feat/x-slice-1": snap("a") } }, FACTS),
  pushed: { "feat/x": "f1" },
  t0: "tree0",
  merges: [{ iid: 11, head: "ah", commit: "c11", tree: "t1", ok: true }],
  greens: ["t1"],
  ...extra,
});

const STACK = { umbrella: { iid: 10, source: "feat/x", target: "main" } };

const client = () => fakeClient({ mrs: threeSliceMrs() });

describe("run record", () => {
  it("round-trips", () => {
    const body = renderRecord(record(), ["!11 merged — contents ✓"]);
    expect(body.startsWith(MARKER)).toBe(true);
    expect(body).toContain("!11 merged — contents ✓");
    expect(parseRecord(body)).toEqual(record());
  });

  it("a record round-trips facts and writes", () => {
    const writes = [
      {
        kind: "retarget",
        iid: 12,
        branch: "feat/x-slice-2",
        detail: "feat/x-slice-1 → feat/x",
        at: "2026-11-29T10:00:00.000Z",
      },
      {
        kind: "accept-drop",
        branch: "feat/x-slice-1",
        detail: "dropped abcdef12 slice 1: two",
        at: "2026-11-29T10:01:00.000Z",
      },
    ];
    const data = record({ writes });
    const parsed = parseRecord(renderRecord(data, renderProof(STACK, data)));
    expect(parsed?.facts).toEqual(FACTS);
    expect(parsed?.writes).toEqual(writes);
    const proof = renderProof(STACK, data).join("\n");
    expect(proof).toContain("approval reset on push: unverified");
    expect(proof).toContain("retarget !12 (feat/x-slice-2): feat/x-slice-1 → feat/x");
    expect(proof).toContain("accept-drop feat/x-slice-1: dropped abcdef12 slice 1: two");
    expect(proof).toContain("!11 — merged as c11 — contents ✓");
  });

  it("a resolution diff holding a code fence stays inside its own fenced block", () => {
    const diff = [
      "--- a/README.md",
      "+++ b/README.md",
      "@@ -1,3 +1,3 @@",
      " ```",
      "-old",
      "+new",
      " ````",
    ].join("\n");
    const resolved = [
      { branch: "feat/x-slice-1", files: ["README.md"], note: "kept both", commit: "r1", diff },
    ];
    const lines = renderProof(STACK, record({ resolved }));
    const open = lines.findIndex((l) => /^ {4}`{3,}diff$/.test(l));
    expect(open).toBeGreaterThan(-1);
    const fence = lines[open].trim().length - "diff".length;
    // The first line a Markdown renderer reads as closing the block: backticks only, as many.
    const closes = (l: string) => /^`+$/.test(l.trim()) && l.trim().length >= fence;
    const close = lines.findIndex((l, i) => i > open && closes(l));
    expect(lines.slice(open + 1, close).map((l) => l.slice(4))).toEqual(diff.split("\n"));
  });

  it("ignores other notes", () => {
    expect(parseRecord("LGTM")).toBeNull();
  });

  it("a note whose marker is missing is not a record", () => {
    const body = renderRecord(record(), []).replace(MARKER, "");
    expect(parseRecord(body)).toBeNull();
    expect(parseRecord(body.replace(MARKER, "<!-- merge-stack:run-record v1 -->"))).toBeNull();
  });

  it("loadRecord picks the oldest record note of the token's user", async () => {
    const gl = client();
    const { id } = await gl.createNote(10, renderRecord(record(), []));
    await gl.createNote(10, "LGTM");
    await gl.createNote(10, renderRecord(record({ t0: "newer" }), []));
    await gl.createNote(10, "a later plain note");

    const loaded = await loadRecord(gl, 10);
    expect(loaded?.noteId).toBe(id);
    expect(loaded?.data.t0).toBe("tree0");
  });

  it("loadRecord ignores a marker note by another author", async () => {
    const gl = client();
    const { id } = await gl.createNote(10, renderRecord(record(), []));
    const forged = gl.noteBy(10, renderRecord(record({ t0: "forged", greens: ["x"] }), []), 99);

    const loaded = await loadRecord(gl, 10);
    expect(loaded?.noteId).toBe(id);
    expect(loaded?.data.t0).toBe("tree0");

    const alone = client();
    alone.noteBy(10, renderRecord(record({ t0: "forged" }), []), 99);
    expect(await loadRecord(alone, 10)).toBeNull();
    expect(forged).toBeGreaterThan(id);
  });

  it("loadRecord finds a record behind more than 100 newer notes", async () => {
    const gl = client();
    const { id } = await gl.createNote(10, renderRecord(record(), []));
    for (let i = 0; i < 150; i++) await gl.createNote(10, `note ${i}`);
    expect((await loadRecord(gl, 10))?.noteId).toBe(id);
  });

  it("loadRecord is null without a record", async () => {
    const gl = client();
    await gl.createNote(10, "LGTM");
    expect(await loadRecord(gl, 10)).toBeNull();
  });

  it("saveRecord creates the note, then updates it in place", async () => {
    const gl = client();
    const id = await saveRecord(gl, 10, null, record({ t0: null }), []);
    expect(await saveRecord(gl, 10, id, record(), ["done"])).toBe(id);
    expect(await gl.listNotes(10)).toHaveLength(1);
    expect((await loadRecord(gl, 10))?.data.t0).toBe("tree0");
  });
});
