// /hitl:merge-stack — step 3 of a run: the wipe MR, once every slice is merged into the feature
// branch. It is one generated `[skip ci]` commit, built on the top slice's head as it was before
// any restack, so it is never restacked like a slice: its one commit is carried onto the feature
// branch (`rebase --onto <feature head> <wipe head>^`), and the result must delete only files
// under `docs/superpowers/` and leave none there. Then it is pushed with lease, retargeted, marked
// ready (it is generated, so its Draft never pauses the run) and merged, and the feature branch's
// tree is checked against it. It gets no pipeline wait and no fix attempts.
//
// The feature head from before the wipe is saved as `record.preWipe` before the merge: the
// umbrella's green on it stands after the wipe only if the wipe changed nothing outside the docs.

import { contains, git, headOf } from "./git.mjs";
import { mergeSlice, retargetNext } from "./mergeSlice.mjs";
import { pushWithLease, rebaseOnto } from "./restack.mjs";

const DOCS = "docs/superpowers/";

const short = (sha) => sha.slice(0, 8);

const handover = (message) => ({ kind: "handover", message: `Hand over: ${message}` });

const lines = (out) => out.split("\n").filter(Boolean);

/**
 * @param {{ gitlab: object; dir: string; save: () => Promise<void>; now?: () => number;
 *   sleep?: (ms: number) => Promise<void> }} ctx
 * @param {{ umbrella: { source: string }; wipe: { iid: number; source: string; state: string;
 *   draft: boolean } | null }} stack
 * @param {import("./runRecord.mjs").RunRecord} record
 * @returns {Promise<{ kind: "merged" } | { kind: "handover"; message: string }>}
 */
export async function wipeStep(ctx, stack, record) {
  const { gitlab, dir, save, now = Date.now, sleep } = ctx;
  const { wipe } = stack;
  if (!wipe || wipe.state === "merged") return { kind: "merged" };
  const feature = stack.umbrella.source;
  const branch = wipe.source;
  const featureHead = headOf(dir, `origin/${feature}`);
  const from = headOf(dir, `origin/${branch}`);
  const rebuild = "Rebuild it with /hitl:umbrella-pr, then re-run /hitl:merge-stack.";

  // 0. One commit, on the feature head (carried by an interrupted run) or on the top slice's
  // head the run started from (as built): more is a commit added by hand, which step 1 would lose.
  const top = stack.slices?.at(-1);
  const builtOn = [featureHead, top && record.baseline.slices[top.source]?.head].find(
    (sha) => sha && contains(dir, sha, from),
  );
  const count = builtOn
    ? Number(git(dir, ["rev-list", "--count", `${builtOn}..${from}`]).stdout)
    : 1;
  if (count > 1) {
    return handover(
      `the wipe MR !${wipe.iid}'s branch ${branch} has ${count} commits on ${short(builtOn)}, not the one the wipe builder makes: a commit was added to it by hand. Nothing was pushed. ${rebuild}`,
    );
  }

  // 1. Carry the one commit over, unless an interrupted run already did.
  let head = from;
  if (headOf(dir, `${from}^`) !== featureHead) {
    const res = rebaseOnto(dir, from, featureHead, headOf(dir, `${from}^`));
    if (res.kind === "conflict") {
      return handover(
        `carrying the wipe commit of !${wipe.iid} onto ${feature} conflicts in ${res.files.join(", ")}; nothing was pushed. ${rebuild}`,
      );
    }
    head = res.head;
  }

  // 2. It deletes only the transient docs, and leaves none.
  const outside = lines(
    git(dir, ["diff", "--name-status", "--no-renames", featureHead, head]).stdout,
  )
    .map((l) => l.split("\t"))
    .filter(([status, path]) => status !== "D" || !path.startsWith(DOCS))
    .map(([, path]) => path);
  if (outside.length > 0) {
    return handover(
      `the wipe MR !${wipe.iid} changes ${outside.join(", ")} outside docs/superpowers/ or keeps a docs file it should delete; it may only delete the transient docs. Nothing was pushed. ${rebuild}`,
    );
  }
  const left = lines(git(dir, ["ls-tree", "-r", "--name-only", head, "--", DOCS]).stdout);
  if (left.length > 0) {
    return handover(
      `the wipe MR !${wipe.iid} leaves ${left.join(", ")} under docs/superpowers/: the docs changed after the wipe was built. Nothing was pushed. ${rebuild}`,
    );
  }

  // 3. Push with lease.
  if (head !== from) {
    const refused = pushWithLease(dir, branch, from, head);
    if (refused?.kind === "lease") {
      return handover(
        `someone pushed to ${branch} during the run; nothing was overwritten. Re-run once it is settled.`,
      );
    }
    if (refused) {
      return handover(
        `GitLab declined the push to ${branch}: ${refused.detail}. That branch was not changed; lift the refusal (a push rule or hook), then re-run /hitl:merge-stack.`,
      );
    }
    record.pushed[branch] = head;
    record.pushedAt[branch] = new Date(now()).toISOString();
    await save();
  }

  // 4. Retarget it to the feature branch; 5. mark it ready.
  if (await retargetNext({ gitlab, now }, { iid: wipe.iid, source: branch }, feature, record)) {
    await save();
  }
  if (wipe.draft) {
    await gitlab.markReady(wipe.iid);
    record.writes.push({
      kind: "undraft",
      iid: wipe.iid,
      branch,
      detail: "marked ready (the wipe MR is generated)",
      at: new Date(now()).toISOString(),
    });
    await save();
  }

  // 6. Merge it, the pre-wipe head saved first; 7. check the feature branch's tree.
  record.preWipe = featureHead;
  await save();
  const merged = await mergeSlice({ gitlab, dir, feature, sleep }, { iid: wipe.iid, sha: head });
  if (merged.kind === "refused") return handover(merged.message);
  record.merges.push({
    iid: wipe.iid,
    head,
    commit: merged.commit,
    tree: merged.tree,
    ok: merged.ok,
  });
  await save();
  if (!merged.ok) {
    return handover(
      `!${wipe.iid} landed with different contents than its branch. Restore ${feature} so its tree matches !${wipe.iid}'s head (${short(head)}), push it, and re-run.`,
    );
  }
  return { kind: "merged" };
}
