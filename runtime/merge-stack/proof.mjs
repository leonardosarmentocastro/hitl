// /hitl:merge-stack — the proof: the human lines of the run record, rendered from its data. The
// same lines head the note on the umbrella and the session's summary, so the completed record is
// the proof: the baseline, the restack check and every conflict resolved in it (the one commit
// allowed to differ from its baseline, with both patch-ids and its diff), every write, one line
// per merge with its tree check, every fix commit, the umbrella's merge and the final check.

const short = (sha) => (sha ?? "").slice(0, 8);

const OUTCOME = {
  done: "done",
  "done-with-explanation": "done with explanation",
  failed: "failed",
};

const reset = (v) => (v === null ? "unverified (the token cannot read it)" : v ? "on" : "off");

/**
 * @param {{ umbrella: { source: string; target?: string; iid?: number } }} stack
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
  const resolved = record.resolved ?? [];
  if (record.t0) {
    const except = resolved.length > 0 ? ", except the resolved conflicts below" : "";
    lines.push(`- T0 ${short(record.t0)}: every slice's change unchanged by the restack${except}.`);
  }
  if (resolved.length > 0) {
    lines.push("- Resolved conflicts (each the only commit allowed to differ from its baseline):");
    for (const r of resolved) {
      const ids = `patch-id ${(r.oldPatchId ?? "").slice(0, 12) || "empty"} → ${(r.newPatchId ?? "").slice(0, 12) || "empty"}`;
      const at = r.commit ? short(r.commit) : "the commit emptied by the resolution";
      lines.push(`  - ${r.branch}: ${r.files.join(", ")} — ${r.note} (${at}, ${ids})`);
      if (r.diff) {
        // Longer than any backtick run in the diff, so a fence in a resolved file cannot close it.
        const longest = Math.max(0, ...(r.diff.match(/`+/g) ?? []).map((run) => run.length));
        const fence = "`".repeat(Math.max(3, longest + 1));
        lines.push(
          "",
          `    ${fence}diff`,
          ...r.diff
            .trimEnd()
            .split("\n")
            .map((l) => `    ${l}`),
          `    ${fence}`,
          "",
        );
      }
    }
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

  const fixes = record.fixes ?? [];
  if (fixes.length === 0) {
    lines.push("- Fixes: none");
  } else {
    lines.push("- Fixes:");
    const umbrella = stack.umbrella.iid !== undefined ? ` (!${stack.umbrella.iid})` : "";
    for (const iid of [...new Set(fixes.map((f) => f.iid))]) {
      lines.push(`  - ${iid === "father" ? `${feature}${umbrella}` : `!${iid}`}:`);
      for (const f of fixes.filter((x) => x.iid === iid)) {
        lines.push(`    - ${short(f.sha)} ${f.summary}`);
      }
    }
  }

  const u = record.umbrella;
  const base = stack.umbrella.target ?? "the base";
  if (u?.M) {
    const iid = stack.umbrella.iid !== undefined ? `!${stack.umbrella.iid}` : "the umbrella";
    lines.push(`- ${iid} (umbrella) — merged into ${base} as ${short(u.M)}`);
  }
  if (u?.outcome) {
    lines.push(`- Final check: ${OUTCOME[u.outcome] ?? u.outcome}`);
    if (u.outcome === "failed") {
      for (const path of u.differing) lines.push(`  - differs from ${feature}: ${path}`);
    } else {
      for (const c of u.landed) {
        const at = c.indexOf(" ");
        const [sha, subject] = at === -1 ? [c, ""] : [c.slice(0, at), c.slice(at + 1)];
        lines.push(`  - also on ${base} in the window: ${short(sha)} ${subject}`);
      }
    }
  }
  return lines;
}
