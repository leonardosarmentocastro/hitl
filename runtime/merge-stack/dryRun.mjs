// /hitl:merge-stack — the writes a run would make, in order. The dry run has no git, so SHAs
// are unknown and it cannot tell whether the base moved: those restacks are conditional.

/**
 * @param {{ umbrella: { iid: number; source: string; target: string };
 *   slices: { iid: number; source: string; state: string }[]; merged: number;
 *   wipe: { iid: number; source: string; state: string; draft: boolean } | null }} stack
 * @returns {string[]}
 */
export function planWrites(stack) {
  const { umbrella, merged, wipe } = stack;
  const feature = umbrella.source;
  const base = umbrella.target;
  const open = stack.slices.filter((s) => s.state === "opened");
  const writes = [`create the run record note on !${umbrella.iid}`];

  if (merged === 0) {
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
