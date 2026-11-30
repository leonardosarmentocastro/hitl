// scripts/__tests__/merge-stack/stackTable.test.ts — reading the table /hitl:umbrella-pr writes.
import { describe, expect, it } from "vitest";
import { parseStackTable } from "../../../runtime/merge-stack/stackTable.mjs";

const block = (...lines: string[]) =>
  ["## Slices", "", "<!-- stack -->", ...lines, "<!-- /stack -->", ""].join("\n");

describe("parseStackTable", () => {
  it("reads the table /hitl:umbrella-pr writes", () => {
    const r = parseStackTable(
      block(
        "| slice | title | PR |",
        "|---|---|---|",
        "| 1 | Left nav | !12 |",
        "| 2 | Banner | — |",
        "Required before merge: !15 removes the transient docs — merge it last. Fix-ups happen before it merges.",
      ),
    );
    expect(r.error).toBeNull();
    expect(r.rows).toEqual([
      { slice: 1, title: "Left nav", mr: 12 },
      { slice: 2, title: "Banner", mr: null },
    ]);
  });

  it("accepts an MR header", () => {
    const r = parseStackTable(
      block("| Slice | Title | MR |", "|---|---|---|", "| 1 | Left nav | !12 |", "| 2 | B | - |"),
    );
    expect(r.error).toBeNull();
    expect(r.rows.map((x) => x.mr)).toEqual([12, null]);
  });

  it("refuses a missing block", () => {
    expect(parseStackTable("## Slices\n\nnothing here\n")).toEqual({
      rows: [],
      error: "no <!-- stack --> table found in the umbrella description",
    });
  });

  it("refuses a 4-cell row", () => {
    const r = parseStackTable(
      block("| slice | title | PR | owner |", "|---|---|---|---|", "| 1 | Left nav | !12 | me |"),
    );
    expect(r.rows).toEqual([]);
    expect(r.error).toContain("4 cells");
  });

  it("refuses slices out of order", () => {
    const r = parseStackTable(
      block("| slice | title | PR |", "|---|---|---|", "| 2 | B | !13 |", "| 1 | A | !12 |"),
    );
    expect(r.rows).toEqual([]);
    expect(r.error).toContain("out of order");
  });

  it("refuses a ref listed twice", () => {
    const r = parseStackTable(
      block("| slice | title | PR |", "|---|---|---|", "| 1 | A | !12 |", "| 2 | B | !12 |"),
    );
    expect(r.rows).toEqual([]);
    expect(r.error).toContain("!12 is listed twice");
  });
});
