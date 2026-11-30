// /hitl:merge-stack — preflight: read the stack from GitLab and say whether a run can start.
//
// Reads only. The umbrella's source is the feature branch and its target the base; its
// `<!-- stack -->` table names the slices in order. The wipe MR is found by its exact head branch
// `<feature branch>-wipe`, never as a table row. Every reason a run must hand over goes in
// `problems`, in the order the checks run; Drafts are listed apart, because the operator clears
// them differently (a draft wipe MR never pauses: the run marks it ready itself).

import { parseStackTable } from "./stackTable.mjs";

const toMr = (raw, approved) => ({
  iid: raw.iid,
  source: raw.source_branch,
  target: raw.target_branch,
  state: raw.state,
  draft: Boolean(raw.draft),
  sha: raw.sha,
  approved,
  webUrl: raw.web_url,
});

async function readMr(gitlab, iid) {
  const [raw, { approved }] = await Promise.all([gitlab.getMr(iid), gitlab.getApprovals(iid)]);
  return { raw, mr: toMr(raw, approved) };
}

/** The wipe MR among every MR on `branch`: closed ones are ignored; one open or merged is it. */
async function findWipe(gitlab, branch) {
  const all = (await gitlab.listMrs({ sourceBranch: branch, state: "all" })).filter(
    (m) => m.source_branch === branch,
  );
  const live = all.filter((m) => m.state !== "closed");
  if (live.length > 1) {
    const refs = live.map((m) => `!${m.iid} (${m.state})`).join(", ");
    return { wipe: null, wipeProblem: `more than one wipe MR on ${branch}: ${refs}` };
  }
  if (live.length === 0) {
    if (all.length === 0) return { wipe: null, wipeProblem: null };
    const refs = all.map((m) => `!${m.iid}`).join(", ");
    return {
      wipe: null,
      wipeProblem: `the wipe MR on ${branch} was closed (${refs}) and none is open: run /hitl:umbrella-pr to rebuild it`,
    };
  }
  const { mr } = await readMr(gitlab, live[0].iid);
  return { wipe: mr, wipeProblem: null };
}

/** GitLab's protected-branch wildcard: `*` matches any run of characters. */
function matchesPattern(pattern, branch) {
  const re = pattern
    .split("*")
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${re}$`).test(branch);
}

async function readFacts(gitlab) {
  const [project, protectedBranches, approvals] = await Promise.all([
    gitlab.getProject(),
    gitlab.listProtectedBranches(),
    gitlab.getProjectApprovals(),
  ]);
  return {
    squashOption: project.squashOption,
    // Only the rules that refuse a force-push matter: a restack force-pushes every branch.
    protectedBranches: protectedBranches.filter((b) => !b.allowForcePush).map((b) => b.name),
    resetOnPush: approvals === null ? null : approvals.resetOnPush,
  };
}

/**
 * @returns {Promise<{ umbrella: object; slices: object[]; merged: number; wipe: object | null;
 *   wipeProblem: string | null; missing: number[]; facts: object; drafts: number[];
 *   unapproved: number[]; problems: string[] }>}
 */
export async function readStack(gitlab, umbrellaIid) {
  const { raw, mr: umbrella } = await readMr(gitlab, umbrellaIid);
  const feature = umbrella.source;
  const problems = [];

  if (umbrella.state !== "opened") {
    problems.push(`the umbrella !${umbrella.iid} is ${umbrella.state}, not open`);
  }

  const table = parseStackTable(raw.description);
  if (table.error) problems.push(table.error);
  const selfRow = table.rows.findIndex((row) => row.mr === umbrella.iid);
  if (selfRow !== -1) {
    problems.push(`stack table row ${selfRow + 1}: !${umbrella.iid} is the umbrella itself`);
  }
  const rows = selfRow === -1 ? table.rows : [];

  const missing = rows.filter((r) => r.mr === null).map((r) => r.slice);
  for (const n of missing) problems.push(`slice ${n} has no MR yet`);

  const slices = [];
  let absent = 0;
  for (const [i, row] of rows.entries()) {
    if (row.mr === null) continue;
    const raw = await gitlab.getMr(row.mr, { allowMissing: true });
    if (raw === null) {
      absent++;
      problems.push(
        `stack table row ${i + 1} (slice ${row.slice}): !${row.mr} does not exist; fix the stack table`,
      );
      continue;
    }
    const { approved } = await gitlab.getApprovals(row.mr);
    slices.push({ ...toMr(raw, approved), slice: row.slice, title: row.title });
  }
  const complete = missing.length === 0 && absent === 0;

  let merged = 0;
  while (merged < slices.length && slices[merged].state === "merged") merged++;

  // The chain is only meaningful with every slice present.
  if (complete) {
    slices.forEach((s, i) => {
      if (s.state === "merged" && i > merged) {
        problems.push(
          `merged slices are not a prefix of the stack: !${s.iid} (slice ${s.slice}) is merged but !${slices[merged].iid} (slice ${merged + 1}) is not`,
        );
      } else if (s.state === "locked") {
        problems.push(
          `!${s.iid} (slice ${s.slice}) is locked: GitLab is merging it, or a merge got stuck; wait and re-run, or hand over`,
        );
      } else if (s.state !== "merged" && s.state !== "opened") {
        problems.push(
          `!${s.iid} (slice ${s.slice}) is ${s.state}, not merged: reopen it or take it out of the stack`,
        );
      }
      const below = slices[i - 1];
      const expected = !below || below.state === "merged" ? feature : below.source;
      // GitLab may keep a merged slice's branch as the next MR's target; the run retargets it.
      const stale = below?.state === "merged" && s.target === below.source;
      if (s.state === "opened" && s.target !== expected && !stale) {
        problems.push(`!${s.iid} (slice ${s.slice}) targets ${s.target}, expected ${expected}`);
      }
    });
  }

  const { wipe, wipeProblem } = await findWipe(gitlab, `${feature}-wipe`);

  const wipeRow = wipe ? slices.findIndex((s) => s.iid === wipe.iid) : -1;
  if (wipeRow !== -1) {
    problems.push(`stack table row ${wipeRow + 1}: !${wipe.iid} is the wipe MR, not a slice`);
  } else if (wipe?.state === "opened" && complete && slices.length > 0) {
    // The wipe builder puts the wipe on the top slice: another target means the table is short.
    // Once every slice merged, GitLab may keep the top slice's branch as its target: the run
    // retargets it.
    const topSlice = slices[slices.length - 1].source;
    const top = merged === slices.length ? feature : topSlice;
    if (wipe.target !== top && !(top === feature && wipe.target === topSlice)) {
      const where = top === feature ? top : `${top} (the top of the stack table)`;
      problems.push(
        `the wipe MR !${wipe.iid} targets ${wipe.target}, not ${where}: a slice may be missing from the stack table`,
      );
    }
  }

  const open = slices.filter((s) => s.state === "opened");
  const gated = [...open];
  if (wipe?.state === "opened") gated.push(wipe);
  if (umbrella.state === "opened") gated.push(umbrella);
  for (const m of gated) {
    if (!m.approved) {
      problems.push(`!${m.iid} is not approved (approving is the operator's or a reviewer's job)`);
    }
  }
  if (wipeProblem) problems.push(wipeProblem);

  const facts = await readFacts(gitlab);
  if (facts.squashOption === "never") {
    problems.push(
      "the project never squashes on merge (squash_option never); the run merges with squash",
    );
  }
  const pushed = [feature, ...open.map((s) => s.source)];
  if (wipe?.state === "opened") pushed.push(wipe.source);
  for (const pattern of facts.protectedBranches) {
    const hit = pushed.filter((b) => matchesPattern(pattern, b));
    if (hit.length > 0) {
      problems.push(
        `${hit.join(", ")} ${hit.length === 1 ? "is" : "are"} protected by ${pattern} without force-push; a restack force-pushes it`,
      );
    }
  }
  if (facts.resetOnPush === true) {
    problems.push(
      "the project removes approvals when commits are added; a restack pushes every branch, so every merge would be refused",
    );
  }

  const drafts = [...open, ...(umbrella.state === "opened" ? [umbrella] : [])]
    .filter((m) => m.draft && m.iid !== wipe?.iid)
    .map((m) => m.iid);

  return {
    umbrella,
    slices,
    merged,
    wipe,
    wipeProblem,
    missing,
    facts,
    drafts,
    unapproved: gated.filter((m) => !m.approved).map((m) => m.iid),
    problems,
  };
}

const mrUrl = (webBase, iid) => `${webBase}/-/merge_requests/${iid}`;

function describe(stack) {
  const { umbrella, wipe, facts } = stack;
  const lines = stack.slices.map(
    (s) => `  ${s.slice}. !${s.iid} ${s.title} (${s.source} -> ${s.target}) ${s.state}`,
  );
  lines.push(
    wipe
      ? `  wipe: !${wipe.iid} (${wipe.source}) ${wipe.state}${wipe.draft ? ", draft" : ""}`
      : "  wipe: none",
  );
  lines.push(`  umbrella: !${umbrella.iid} (${umbrella.source} -> ${umbrella.target})`);
  const reset =
    facts.resetOnPush === null
      ? "unverified (the token cannot read it)"
      : facts.resetOnPush
        ? "on"
        : "off";
  lines.push(`Project: squash ${facts.squashOption}; approval reset on push: ${reset}.`);
  return lines;
}

/**
 * What preflight tells the operator: a hand-over (one line per reason), a pause for Drafts,
 * or the plan. `webBase` is the project's web URL, for links.
 * @returns {{ kind: "handover" | "pause-drafts" | "plan"; message: string; drafts?: object[] }}
 */
export function preflightStep(stack, webBase) {
  const { umbrella } = stack;
  if (stack.problems.length > 0) {
    const lines = stack.problems.map((p) => `Hand over: ${p}.`);
    if (stack.drafts.length > 0) {
      lines.push(
        `Also Draft: ${stack.drafts.map((i) => `!${i}`).join(", ")} (take them out of Draft too).`,
      );
    }
    return { kind: "handover", message: lines.join("\n") };
  }
  if (stack.drafts.length > 0) {
    const drafts = stack.drafts.map((iid) => ({ iid, url: mrUrl(webBase, iid) }));
    return {
      kind: "pause-drafts",
      drafts,
      message: [
        "Paused: these MRs are Drafts. Take them out of Draft, then re-run.",
        ...drafts.map((d) => `- !${d.iid} ${d.url}`),
      ].join("\n"),
    };
  }
  const next = stack.slices[stack.merged];
  return {
    kind: "plan",
    message: [
      `Stack !${umbrella.iid} (${umbrella.source} -> ${umbrella.target}): ${stack.slices.length} slices, ${stack.merged} merged.`,
      ...describe(stack),
      next
        ? `Next: merge !${next.iid} (slice ${next.slice}).`
        : stack.wipe?.state === "opened"
          ? `Next: merge the wipe MR !${stack.wipe.iid}.`
          : `Next: merge the umbrella !${umbrella.iid}.`,
    ].join("\n"),
  };
}
