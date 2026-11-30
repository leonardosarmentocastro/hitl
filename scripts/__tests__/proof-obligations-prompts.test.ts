// scripts/__tests__/proof-obligations-prompts.test.ts
// Text pins for proof obligations: the doctrine, the commands and the agents, in both install
// modes, carry the rules the evidence script and the reviewers act on.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderAll, renderPlugin, THIS_REPO_CHOICES } from "../../installer/lib.mjs";
import { QUESTIONS } from "./helpers/evidence-pass";

const ROOT = process.cwd();
const installed = renderAll(ROOT, THIS_REPO_CHOICES);
const plugin = renderPlugin(ROOT);
const flat = (t: string) => t.replace(/\s+/g, " ");

describe("the doctrine", () => {
  const doctrines: [string, string][] = [
    ["installed", installed.get(".hitl/HITL.md")!.content],
    ["plugin", plugin.get("doctrine/HITL.md")!.content],
  ];

  for (const [form, text] of doctrines)
    it(`(${form}) the doctrine states the declaring rules`, () => {
      const t = flat(text);
      expect(text.match(/^## Proof obligations$/gm)).toHaveLength(1);
      for (const s of [
        ...QUESTIONS,
        "### O1 — The Settings screen matches its design",
        "None beyond the tests.",
        "The section is never absent and never empty.",
        "Claim and Reference are always written in the obligation.",
        "It can only be APPLY or YOUR CALL — never declined.",
        "is always refused, whatever its `**Reviewed:**` line says",
        '"Brainstorm (ends with the evidence pass)" -> "Spec committed"',
        "The `## Proof obligations` heading of a spec, its `### O<N> —` headings and the `None beyond the tests.` line",
        "The `## Evidence kinds` heading of `AGENTS.md` and the parts of a kind, **Touches** among them",
      ])
        expect(t).toContain(s);
    });

  it("kinds live in AGENTS.md when installed and in project memory otherwise", () => {
    expect(doctrines[0][1]).toContain("under `## Evidence kinds`");
    expect(doctrines[0][1]).not.toContain("evidence-kind");
    expect(flat(doctrines[1][1])).toContain(
      "`gates`, `review-context`, `pr-section`, `quirk`, `evidence-kind`",
    );
    expect(flat(doctrines[1][1])).toContain("a project-memory fact of type `evidence-kind`");
  });

  it("/hitl:customize names the new invariants", () => {
    expect(flat(readFileSync(join(ROOT, "commands/customize.md"), "utf8"))).toContain(
      "the `## Proof obligations` heading, its `### O<N> —` headings and the `None beyond the tests.` line, the `## Evidence kinds` heading and a kind's parts",
    );
  });
});
