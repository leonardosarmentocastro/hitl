// /hitl:merge-stack — the proof: the human lines of the run record, rendered from its data. The
// same lines head the note on the umbrella and the session's summary, so the completed record is
// the proof. This slice writes the baseline, the restack check, the writes and the merges; the
// final check comes with the umbrella.

const short = (sha) => (sha ?? "").slice(0, 8);

const reset = (v) => (v === null ? "unverified (the token cannot read it)" : v ? "on" : "off");

/**
 * @param {{ umbrella: { source: string } }} stack
 * @param {import("./runRecord.mjs").RunRecord} record
 * @returns {string[]}
 */
export function renderProof(stack, record) {
  const feature = stack.umbrella.source;
  const { baseline, facts } = record;
  const lines = ["**/hitl:merge-stack run record**", ""];

  lines.push(
    `- Baseline: base ${short(baseline.base)}, ${feature} ${short(baseline.feature.head)}, ${Object.keys(baseline.slices).length} open slices.`,
  );
  if (facts) {
    lines.push(
      `- Project: squash ${facts.squashOption}; approval reset on push: ${reset(facts.resetOnPush)}.`,
    );
  }
  if (record.t0) {
    lines.push(`- T0 ${short(record.t0)}: every slice's change unchanged by the restack.`);
  }

  for (const w of record.writes) {
    const who = w.iid !== undefined ? `!${w.iid}${w.branch ? ` (${w.branch})` : ""}` : w.branch;
    lines.push(`- ${w.kind} ${who}: ${w.detail}`);
  }

  for (const m of record.merges) {
    const restored = m.restored ? ` (${feature} restored by the operator)` : "";
    const as = m.commit ? `merged as ${short(m.commit)}` : `head ${short(m.head)}`;
    lines.push(`- !${m.iid} — ${as} — contents ${m.ok ? "✓" : "✗"}${restored}`);
  }
  return lines;
}
