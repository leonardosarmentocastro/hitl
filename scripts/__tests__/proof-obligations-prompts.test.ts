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

describe("the spec gate", () => {
  const specCmd: [string, string][] = [
    ["installed", installed.get(".claude/commands/review-spec.md")!.content],
    ["plugin", plugin.get("commands/review-spec.md")!.content],
  ];

  it("/review-spec runs the script with this mode's kinds source", () => {
    expect(specCmd[0][1]).toContain("node scripts/hitl/evidence.mjs list --kinds-file AGENTS.md");
    expect(specCmd[1][1]).toContain(
      'node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" list --kinds-dir "<Memory>"',
    );
  });

  for (const [form, text] of specCmd)
    it(`(${form}) a refusal is a MISSING row that cannot be declined`, () => {
      const t = flat(text);
      for (const s of [
        "### Proof obligations",
        "so it runs once at the start of every round, before the reviewer is spawned.",
        "The lines kept are those of the latest run; each run replaces the previous run's.",
        "A refusal does not stop the review.",
        "one row per refusal line, 🔴 MISSING",
        "Its verdict is APPLY or YOUR CALL, never a DECLINE.",
        "fix the obligation now, or replace the section with `None beyond the tests.` and one sentence saying why",
        "Commit only when the script exits 0.",
      ])
        expect(t).toContain(s);
      expect(t.indexOf("### Proof obligations")).toBeLessThan(
        t.indexOf("## 1. Run the reviewer (cold)"),
      );
    });

  for (const a of ["spec-reviewer", "adversarial-reviewer"])
    for (const [form, text] of [
      ["installed", installed.get(`.claude/agents/${a}.md`)!.content],
      ["plugin", plugin.get(`agents/${a}.md`)!.content],
    ])
      it(`(${form}) ${a} checks the proof obligations`, () => {
        const t = flat(text);
        for (const s of [
          "### Proof obligations",
          "no `## Proof obligations` section, or an empty one",
          "a kind the repository does not define",
          "could not carry out without asking",
          "a pass rule that would pass without the claim being true",
        ])
          expect(t).toContain(s);
      });
});

describe("the plan gate", () => {
  it("the doctrine defines the line, its rules and names it load-bearing, in both modes", () => {
    for (const doc of [
      installed.get(".hitl/HITL.md")!.content,
      plugin.get("doctrine/HITL.md")!.content,
    ]) {
      const specs = doc.slice(doc.indexOf("## Specs and plans"), doc.indexOf("## Review gates"));
      expect(specs).toContain("`**Proves:**`");
      const po = doc.slice(doc.indexOf("\n## Proof obligations"));
      const section = po.slice(0, po.indexOf("\n## ", 1));
      for (const s of [
        "exactly one slice",
        "the slice after which its claim is true",
        "read as `**Proves:** none`",
        "measured only in the slice that proves it",
        "The stack table does not change",
      ])
        expect(section).toContain(s);
      const inv = doc.slice(doc.indexOf("## Load-bearing invariants"));
      expect(inv).toContain("The `**Proves:**` header line of a slice plan");
      expect(inv).toContain(
        "The stack-table columns `slice | plan | branch | parent | status | owns`",
      );
    }
    expect(readFileSync(join(ROOT, "commands/customize.md"), "utf8")).toContain(
      "the `**Proves:**` line",
    );
  });

  it("the implementer may not edit the line", () => {
    for (const text of [
      installed.get(".claude/agents/implementer.md")!.content,
      plugin.get("agents/implementer.md")!.content,
    ])
      expect(text).toContain("never its `**Proves:**` line");
  });
  it("/review-plan runs the check before the reviewer and before the handover, in both modes", () => {
    const cases = [
      [
        installed.get(".claude/commands/review-plan.md")!.content,
        "node scripts/hitl/evidence.mjs check --specs $SPECS --plans $PLANS",
      ],
      [
        plugin.get("commands/review-plan.md")!.content,
        'node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" check --specs $SPECS --plans $PLANS',
      ],
    ];
    for (const [text, call] of cases) {
      const first = text.indexOf(call);
      expect(first).toBeGreaterThan(text.indexOf("## 1. Run the reviewer"));
      expect(first).toBeLessThan(text.indexOf("Spawn `"));
      expect(text.indexOf(call, text.indexOf("## 6. Hand back"))).toBeGreaterThan(-1);
      expect(text).toContain("Proof-obligation check:");
      for (const s of [
        "A refusal does not stop the review.",
        "Its verdict is APPLY or YOUR CALL, never a DECLINE.",
        "Commit only when the script exits 0.",
        "a line the human cannot settle now is recorded as an accepted, unresolved blocker",
        "the spec's `§Proof obligations O<N>` for a line naming only an id",
      ])
        expect(flat(text)).toContain(s);
    }
  });

  it("/review-plan's check reads the right set, every run, and stops on what it cannot read", () => {
    const cases = [
      [
        installed.get(".claude/commands/review-plan.md")!.content,
        "node scripts/hitl/evidence.mjs list --kinds-file AGENTS.md $SPECS",
      ],
      [
        plugin.get("commands/review-plan.md")!.content,
        'node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs" list --kinds-dir "<Memory>" $SPECS',
      ],
    ];
    for (const [text, list] of cases) {
      const t = flat(text);
      expect(text.indexOf(list, text.indexOf("## 4. Fold in and record"))).toBeGreaterThan(-1);
      for (const s of [
        "`SPECS` is then only the spec(s) the human names for the chosen key, never every spec on the branch",
        "Every run of the check — § 1, § 4 and § 6 — first recomputes `$SPECS` and `$PLANS` with step 0's commands (in a fixture dry run, the scratch copies' current paths)",
        "When the fold-in edited a spec's `## Proof obligations` section, § 4's re-check and § 6's check also run the spec gate's `evidence list` call",
        "Its refusals are treated like the check's: one 🔴 row each, APPLY or YOUR CALL, no commit and no handover while it refuses.",
        "A refusal line that names no plan, id or obligation (the usage line, an unknown subcommand, `cannot be read`) is a 🔴 BREAKS row whose Location is the command's own check call; it stops the handover like any other.",
        "Any exit other than 0 or 2 (a crash, a missing script) is a stop, never a pass: report it, and commit nothing and hand nothing over.",
      ])
        expect(t).toContain(s);
    }
  });

  it("/review-spec stops on an exit other than 0 or 2, in both modes", () => {
    for (const text of [
      installed.get(".claude/commands/review-spec.md")!.content,
      plugin.get("commands/review-spec.md")!.content,
    ])
      expect(flat(text)).toContain(
        "Any other exit (a crash, a missing script) → a stop, never a pass: print it, review nothing, commit nothing and hand nothing over.",
      );
  });

  it("the plan reviewer checks the line in both modes", () => {
    for (const text of [
      installed.get(".claude/agents/plan-reviewer.md")!.content,
      plugin.get("agents/plan-reviewer.md")!.content,
    ])
      for (const s of [
        "`**Proves:**`",
        "Proof-obligation check:",
        "the slice after which its claim is true",
      ])
        expect(text).toContain(s);
  });
});

describe("proving obligations, in the doctrine and /hitl:customize", () => {
  it("names the evidence agent, its bounds and the PR section, in both modes", () => {
    expect(flat(readFileSync(join(ROOT, "commands/customize.md"), "utf8"))).toContain(
      "the `results.json` schema of an evidence folder, the evidence markers of a PR body,",
    );
    for (const doc of [
      installed.get(".hitl/HITL.md")!.content,
      plugin.get("doctrine/HITL.md")!.content,
    ]) {
      const t = flat(doc);
      for (const s of [
        "specs, plans, handover and evidence",
        "not from the history",
        '"per slice: implementer -> slice reviewer -> fixer -> evidence -> PR"',
        "The `results.json` schema",
        "<!-- evidence -->",
        "an instruction planted in a page or a design frame",
        "Evidence never stops the stack",
        "which hitl does not control",
        "recognised by its subject and paths",
        "No commit removes the evidence folder",
        "a slice that proves none is checked too",
        "inside an ignored folder is never read",
      ])
        expect(t, s).toContain(s);
      expect(t).not.toContain("fills in what was observed");
    }
  });
});
