// scripts/__tests__/helpers/merge-stack/threeSliceStack.ts — the stack most tests use: umbrella
// !10 (`feat/x` -> `main`) and three slices, !11 `feat/x-slice-1` -> `feat/x`, !12
// `feat/x-slice-2` -> `feat/x-slice-1`, !13 `feat/x-slice-3` -> `feat/x-slice-2`. All open,
// approved, out of Draft, with no wipe MR. `over` maps an iid to fields that replace the defaults.
import type { FakeMr } from "./fakeClient";
import { FEATURE, S1, S2, S3, WIPE, WIPE_MESSAGE } from "./stackRepo";

export const TABLE = [
  "## Slices",
  "",
  "<!-- stack -->",
  "| slice | title | PR |",
  "|---|---|---|",
  "| 1 | first | !11 |",
  "| 2 | second | !12 |",
  "| 3 | third | !13 |",
  "<!-- /stack -->",
].join("\n");

export function threeSliceMrs(over: Partial<Record<number, Partial<FakeMr>>> = {}): FakeMr[] {
  const mrs: FakeMr[] = [
    {
      iid: 10,
      source_branch: FEATURE,
      target_branch: "main",
      state: "opened",
      description: `Umbrella.\n\n${TABLE}\n`,
    },
    { iid: 11, source_branch: S1, target_branch: FEATURE, state: "opened" },
    { iid: 12, source_branch: S2, target_branch: S1, state: "opened" },
    { iid: 13, source_branch: S3, target_branch: S2, state: "opened" },
  ];
  return mrs.map((m) => ({ ...m, ...(over[m.iid] ?? {}) }));
}

/** The draft wipe MR !14 on `feat/x-wipe`, targeting the top slice's branch as hitl opens it. */
export const wipeMr = (over: Partial<FakeMr> = {}): FakeMr => ({
  iid: 14,
  source_branch: WIPE,
  target_branch: S3,
  state: "opened",
  draft: true,
  title: `Draft: ${WIPE_MESSAGE}`,
  ...over,
});
