// scripts/__tests__/merge-stack/preflight.test.ts — reading a hitl stack and whether a run can start.
import { describe, expect, it } from "vitest";
import { preflightStep, readStack } from "../../../runtime/merge-stack/preflight.mjs";
import { type FakeMr, type FakeWorld, fakeClient } from "../helpers/merge-stack/fakeClient";

const WEB = "https://gitlab.example/g/r";

const table = (cells: string[]) =>
  [
    "## Slices",
    "",
    "<!-- stack -->",
    "| slice | title | PR |",
    "|---|---|---|",
    ...cells.map((c, i) => `| ${i + 1} | Slice ${i + 1} | ${c} |`),
    "Required before merge: !15 removes the transient docs — merge it last. Fix-ups happen before it merges.",
    "<!-- /stack -->",
  ].join("\n");

/** Umbrella !10 (feat/x -> main), slices !11 and !12, the draft wipe !15. */
function world(
  over: Partial<Record<number, Partial<FakeMr>>> = {},
  extra: Partial<FakeWorld> = {},
) {
  const mrs: FakeMr[] = [
    {
      iid: 10,
      source_branch: "feat/x",
      target_branch: "main",
      state: "opened",
      description: table(["!11", "!12"]),
    },
    { iid: 11, source_branch: "feat/x-slice-1", target_branch: "feat/x", state: "opened" },
    { iid: 12, source_branch: "feat/x-slice-2", target_branch: "feat/x-slice-1", state: "opened" },
    {
      iid: 15,
      source_branch: "feat/x-wipe",
      target_branch: "feat/x-slice-2",
      state: "opened",
      draft: true,
    },
  ];
  return {
    mrs: mrs.map((m) => ({ ...m, ...(over[m.iid] ?? {}) })),
    ...extra,
  } as FakeWorld;
}

async function step(w: FakeWorld) {
  const stack = await readStack(fakeClient(w), 10);
  return { stack, step: preflightStep(stack, WEB) };
}

describe("preflight", () => {
  it("a row with no MR", async () => {
    const w = world({ 10: { description: table(["!11", "—"]) } });
    const { step: s } = await step(w);
    expect(s.kind).toBe("handover");
    expect(s.message).toBe("Hand over: slice 2 has no MR yet.");
  });

  it("a broken chain", async () => {
    const { step: s } = await step(world({ 12: { target_branch: "feat/x" } }));
    expect(s.kind).toBe("handover");
    expect(s.message).toContain("!12");
    expect(s.message).toContain("feat/x-slice-1");
  });

  it("merged slices not a prefix", async () => {
    const { step: s } = await step(world({ 12: { state: "merged" } }));
    expect(s.kind).toBe("handover");
    expect(s.message).toContain("prefix");
  });

  it("a draft slice or umbrella", async () => {
    const { step: s } = await step(world({ 10: { draft: true }, 12: { draft: true } }));
    expect(s.kind).toBe("pause-drafts");
    expect(s.drafts).toEqual([
      { iid: 12, url: `${WEB}/-/merge_requests/12` },
      { iid: 10, url: `${WEB}/-/merge_requests/10` },
    ]);
  });

  it("a draft wipe MR does not pause", async () => {
    const { step: s } = await step(world());
    expect(s.kind).toBe("plan");
  });

  for (const iid of [12, 15, 10])
    it(`an unapproved open slice, wipe MR or umbrella (!${iid})`, async () => {
      const { step: s } = await step(world({ [iid]: { approved: false } }));
      expect(s.kind).toBe("handover");
      expect(s.message).toContain(`!${iid} is not approved`);
    });

  it("an unapproved merged slice is fine", async () => {
    const { step: s } = await step(
      world({ 11: { state: "merged", approved: false }, 12: { target_branch: "feat/x" } }),
    );
    expect(s.kind).toBe("plan");
  });

  it("wipeProblem: two open wipe MRs", async () => {
    const w = world();
    w.mrs.push({ iid: 16, source_branch: "feat/x-wipe", target_branch: "feat/x", state: "opened" });
    const { stack, step: s } = await step(w);
    expect(stack.wipeProblem).toContain("!15");
    expect(s.kind).toBe("handover");
    expect(s.message).toContain(stack.wipeProblem);
  });

  it("wipeProblem: only closed wipe MRs", async () => {
    const { stack, step: s } = await step(world({ 15: { state: "closed" } }));
    expect(stack.wipe).toBeNull();
    expect(stack.wipeProblem).not.toBeNull();
    expect(s.kind).toBe("handover");
  });

  it("no wipe MR at all is a stack without one", async () => {
    const w = world();
    w.mrs = w.mrs.filter((m) => m.iid !== 15);
    const { stack, step: s } = await step(w);
    expect(stack.wipe).toBeNull();
    expect(stack.wipeProblem).toBeNull();
    expect(s.kind).toBe("plan");
  });

  it('squash_option "never"', async () => {
    const { step: s } = await step(world({}, { squashOption: "never" }));
    expect(s.kind).toBe("handover");
    expect(s.message).toContain("squash");
  });

  it("a stack branch protected without force-push", async () => {
    const { step: s } = await step(
      world({}, { protectedBranches: [{ name: "feat/x-slice-2", allowForcePush: false }] }),
    );
    expect(s.kind).toBe("handover");
    expect(s.message).toContain("feat/x-slice-2");
  });

  it("a protected-branch wildcard such as feat/*", async () => {
    const { step: s } = await step(
      world({}, { protectedBranches: [{ name: "feat/*", allowForcePush: false }] }),
    );
    expect(s.kind).toBe("handover");
    expect(s.message).toContain("feat/*");
  });

  it("a protected branch that allows force-push is fine", async () => {
    const { step: s } = await step(
      world({}, { protectedBranches: [{ name: "feat/*", allowForcePush: true }] }),
    );
    expect(s.kind).toBe("plan");
  });

  it("resetOnPush true", async () => {
    const { step: s } = await step(world({}, { projectApprovals: { resetOnPush: true } }));
    expect(s.kind).toBe("handover");
    expect(s.message).toBe(
      "Hand over: the project removes approvals when commits are added; a restack pushes every branch, so every merge would be refused.",
    );
  });

  it("resetOnPush null", async () => {
    const { stack, step: s } = await step(world({}, { projectApprovals: null }));
    expect(stack.facts.resetOnPush).toBeNull();
    expect(s.kind).toBe("plan");
    expect(s.message).toContain("approval reset on push: unverified (the token cannot read it)");
  });

  it("one closed and one open wipe", async () => {
    const w = world({ 15: { state: "closed" } });
    w.mrs.push({
      iid: 16,
      source_branch: "feat/x-wipe",
      target_branch: "feat/x-slice-2",
      state: "opened",
      draft: true,
    });
    const { stack, step: s } = await step(w);
    expect(stack.wipe?.iid).toBe(16);
    expect(stack.wipeProblem).toBeNull();
    expect(s.kind).toBe("plan");
    expect(s.message).toContain("!16");
  });

  it("a clean stack", async () => {
    const { stack, step: s } = await step(world());
    expect(stack.merged).toBe(0);
    expect(stack.missing).toEqual([]);
    expect(stack.umbrella).toMatchObject({ iid: 10, source: "feat/x", target: "main" });
    expect(stack.slices.map((x: { slice: number; iid: number }) => [x.slice, x.iid])).toEqual([
      [1, 11],
      [2, 12],
    ]);
    expect(stack.wipe).toMatchObject({ iid: 15, source: "feat/x-wipe", draft: true });
    expect(stack.facts).toEqual({
      squashOption: "default_off",
      protectedBranches: ["main"],
      resetOnPush: false,
    });
    expect(s.kind).toBe("plan");
    expect(s.message).toContain("!11");
    expect(s.message).toContain("!12");
    expect(s.message).toMatch(/!11 .*opened/);
  });

  it("a merged slice keeps its source and sha from its own record", async () => {
    const { stack, step: s } = await step(
      world({
        11: { state: "merged", sha: "abc123" },
        12: { target_branch: "feat/x" },
      }),
    );
    expect(stack.merged).toBe(1);
    expect(stack.slices[0]).toMatchObject({ source: "feat/x-slice-1", sha: "abc123" });
    expect(s.kind).toBe("plan");
  });

  it("a slice still targeting its merged parent's branch is fine: the run retargets it", async () => {
    // GitLab keeps the merged slice's branch and the next MR's target; a run that stopped
    // between the merge and its retarget resumes.
    const { step: s } = await step(world({ 11: { state: "merged" } }));
    expect(s.kind).toBe("plan");
  });

  it("a slice targeting neither its merged parent's branch nor the feature branch", async () => {
    const { step: s } = await step(
      world({ 11: { state: "merged" }, 12: { target_branch: "feat/other" } }),
    );
    expect(s.kind).toBe("handover");
    expect(s.message).toContain("!12");
  });

  it("a slice MR missing from the stack table: the wipe targets an unlisted branch", async () => {
    const w = world({ 15: { target_branch: "feat/x-slice-3" } });
    w.mrs.push({
      iid: 13,
      source_branch: "feat/x-slice-3",
      target_branch: "feat/x-slice-2",
      state: "opened",
    });
    const { step: s } = await step(w);
    expect(s.kind).toBe("handover");
    expect(s.message).toBe(
      "Hand over: the wipe MR !15 targets feat/x-slice-3, not feat/x-slice-2 (the top of the stack table): a slice may be missing from the stack table.",
    );
  });

  it("every slice merged: the wipe MR targets the feature branch, or the merged top slice's", async () => {
    const merged = world({
      11: { state: "merged" },
      12: { state: "merged", target_branch: "feat/x" },
      15: { target_branch: "feat/x" },
    });
    expect((await step(merged)).step.kind).toBe("plan");
    // GitLab may keep the merged top slice's branch as the wipe's target: the run retargets it.
    const stale = world({
      11: { state: "merged" },
      12: { state: "merged", target_branch: "feat/x" },
    });
    const { step: kept } = await step(stale);
    expect(kept.kind, kept.message).toBe("plan");
    expect(kept.message).toContain("Next: merge the wipe MR !15.");
    const elsewhere = world({
      11: { state: "merged" },
      12: { state: "merged", target_branch: "feat/x" },
      15: { target_branch: "feat/other" },
    });
    const { step: s } = await step(elsewhere);
    expect(s.kind).toBe("handover");
    expect(s.message).toContain("the wipe MR !15 targets feat/other, not feat/x");
  });

  it("a locked slice MR: wait or hand over, never drop the slice", async () => {
    const { step: s } = await step(world({ 12: { state: "locked" } }));
    expect(s.kind).toBe("handover");
    expect(s.message).toBe(
      "Hand over: !12 (slice 2) is locked: GitLab is merging it, or a merge got stuck; wait and re-run, or hand over.",
    );
  });

  it("a table row that is the wipe MR", async () => {
    const w = world({ 10: { description: table(["!11", "!12", "!15"]) } });
    const { step: s } = await step(w);
    expect(s.kind).toBe("handover");
    expect(s.message).toBe("Hand over: stack table row 3: !15 is the wipe MR, not a slice.");
  });

  it("a table row naming an MR that does not exist", async () => {
    const w = world({ 10: { description: table(["!11", "!13"]) } });
    const { step: s } = await step(w);
    expect(s.kind).toBe("handover");
    expect(s.message).toBe(
      "Hand over: stack table row 2 (slice 2): !13 does not exist; fix the stack table.",
    );
  });

  it("a description with no stack block is a hand-over, not a crash", async () => {
    const { step: s } = await step(world({ 10: { description: "hand-written" } }));
    expect(s.kind).toBe("handover");
    expect(s.message).toContain("no <!-- stack --> table found");
  });
});
