// /hitl:merge-stack — the writes a run would make, in order. The dry run has no git, so SHAs
// are unknown and it cannot tell whether the base moved: those restacks are conditional. During
// a run (a run record exists) it plans only what remains, and lists what the record holds.

/**
 * @param {{ umbrella: { iid: number; source: string; target: string };
 *   slices: { iid: number; source: string; state: string }[]; merged: number;
 *   wipe: { iid: number; source: string; state: string; draft: boolean } | null }} stack
 * @param {import("./runRecord.mjs").RunRecord | null} [record] the run's record, when one exists
 * @returns {string[]}
 */
export function planWrites(stack, record = null) {
  const { umbrella, merged, wipe } = stack;
  const feature = umbrella.source;
  const base = umbrella.target;
  const open = stack.slices.filter((s) => s.state === "opened");
  const writes = record ? [] : [`create the run record note on !${umbrella.iid}`];

  // A slice above a merged one may still target the merged branch: the run moves it first.
  const first = open[0];
  if (merged > 0 && first && first.target !== feature) {
    writes.push(
      `restack: ${first.source} onto ${feature}`,
      `retarget: !${first.iid} (${first.source}) to ${feature}`,
    );
  }
  if (merged === 0 && !(record && record.t0 !== null)) {
    const branches = open.map((s) => s.source).join(", ");
    writes.push(
      `restack (if ${base} moved): ${feature} onto ${base}${branches ? `, then ${branches}` : ""}`,
    );
  }
  open.forEach((slice, i) => {
    writes.push(`merge: !${slice.iid} (${slice.source}) into ${feature}`);
    const next = open[i + 1];
    if (next) {
      writes.push(
        `restack: ${next.source} onto ${feature}`,
        `retarget: !${next.iid} (${next.source}) to ${feature}`,
      );
    }
  });
  if (wipe?.state === "opened") {
    writes.push(
      `restack the wipe commit onto ${feature}`,
      `retarget: !${wipe.iid} (${wipe.source}) to ${feature}`,
    );
    if (wipe.draft) writes.push(`mark !${wipe.iid} ready`);
    writes.push(`merge !${wipe.iid}`);
  }
  writes.push(
    `restack (if ${base} moved): ${feature} onto ${base}`,
    `merge: !${umbrella.iid} (${feature}) into ${base}`,
    `comment: proof (update of the run record) on !${umbrella.iid}`,
  );
  return writes;
}

const short = (sha) => (sha ?? "").slice(0, 8);

/**
 * The writes a run record already holds, one line each: its writes, then its merges.
 * @param {import("./runRecord.mjs").RunRecord} record
 * @returns {string[]}
 */
export function recordedWrites(record) {
  const lines = record.writes.map((w) => {
    const who = w.iid !== undefined ? `!${w.iid}${w.branch ? ` (${w.branch})` : ""}` : w.branch;
    return `${w.kind} ${who}: ${w.detail}`;
  });
  for (const m of record.merges) {
    lines.push(`merged !${m.iid} as ${short(m.commit ?? m.head)} — contents ${m.ok ? "✓" : "✗"}`);
  }
  return lines;
}
