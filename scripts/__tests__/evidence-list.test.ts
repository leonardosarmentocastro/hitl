// scripts/__tests__/evidence-list.test.ts
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { writeFact } from "../../runtime/memory.mjs";

const SCRIPT = join(process.cwd(), "templates/scripts/evidence.mjs");
const DIR = mkdtempSync(join(tmpdir(), "evidence-list-"));
let n = 0;

/** A spec whose text after the Goal section is `rest`; `header` goes above the first `## `. */
function spec(rest: string, header = "**Status:** draft"): string {
  n += 1;
  const p = join(DIR, `spec-${n}-design.md`);
  writeFileSync(p, `# T\n\n${header}\n\n## Goal\n\ng\n\n${rest}\n`);
  return p;
}

const list = (...args: string[]) =>
  spawnSync("node", [SCRIPT, "list", ...args], { encoding: "utf8" });

function expectOk(r: SpawnSyncReturns<string>, stdout: string) {
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  expect(r.stdout).toBe(stdout);
}

function expectRefused(r: SpawnSyncReturns<string>, ...lines: unknown[]) {
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr.trimEnd().split("\n")).toEqual(lines);
}

const NONE = "## Proof obligations\n\nNone beyond the tests. Nothing here is checked by hand.";

describe("evidence list — the section", () => {
  it("prints none for the none form, reason on the same line or the next", () => {
    expectOk(list(spec(NONE)), "none\n");
    expectOk(
      list(
        spec(
          "## Proof obligations\n\nNone beyond the tests.\nOnly a script changes.\n\n## Later\n\nx",
        ),
      ),
      "none\n",
    );
  });

  it("refuses a spec with no section, whatever its Reviewed line says", () => {
    const p = spec("## Design\n\nd", "**Reviewed:** round 1 (2026-01-01) · round 2 (2026-01-02).");
    expectRefused(
      list(p),
      `evidence: ${p}: no '## Proof obligations' section — add the heading and 'None beyond the tests.' with one sentence saying why`,
    );
  });

  it("refuses an empty section and one that is neither form", () => {
    for (const body of [
      "## Proof obligations\n\n## Later\n\nx",
      "## Proof obligations\n\nTo be decided.",
    ]) {
      const p = spec(body);
      expectRefused(
        list(p),
        `evidence: ${p}: '## Proof obligations' holds no obligation — list them or write 'None beyond the tests.' with one sentence saying why`,
      );
    }
  });

  it("refuses the none form without a reason, and 'None beyond the tests' without its period", () => {
    const a = spec("## Proof obligations\n\nNone beyond the tests.");
    expectRefused(
      list(a),
      `evidence: ${a}: 'None beyond the tests.' needs one sentence saying why`,
    );
    const b = spec("## Proof obligations\n\nNone beyond the tests");
    expectRefused(list(b), expect.stringContaining("holds no obligation"));
  });

  it("refuses two sections in one spec", () => {
    const p = spec(`${NONE}\n\n${NONE}`);
    expectRefused(list(p), `evidence: ${p}: more than one '## Proof obligations' section`);
  });

  it("a quoted heading is not the section", () => {
    const fenced = spec("## Design\n\n```\n## Proof obligations\n\nNone beyond the tests. x\n```");
    expectRefused(list(fenced), expect.stringContaining("no '## Proof obligations' section"));
    expectOk(
      list(
        spec(
          `## Design\n\n~~~md\n## Proof obligations\n~~~\n\n${NONE}`,
          "**Status:** has a `## Proof obligations` section",
        ),
      ),
      "none\n",
    );
  });

  it("reads CRLF like LF", () => {
    const p = spec(NONE);
    writeFileSync(p, readFileSync(p, "utf8").replace(/\n/g, "\r\n"));
    expectOk(list(p), "none\n");
  });

  it("is a usage error without a spec, for an unknown subcommand or option", () => {
    const usage =
      "evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...";
    expectRefused(list(), usage);
    expectRefused(list("--bogus", "x", spec(NONE)), usage);
    expectRefused(
      spawnSync("node", [SCRIPT, "nope"], { encoding: "utf8" }),
      "evidence: unknown subcommand 'nope' — the subcommands are listed at the top of evidence.mjs",
    );
  });

  it("refuses a spec path or a kinds file that cannot be read, as one reason each", () => {
    const dir = mkdtempSync(join(tmpdir(), "unreadable-"));
    expectRefused(list(dir), `evidence: ${dir}: cannot be read (EISDIR)`);
    expectRefused(
      list("--kinds-file", dir, spec(NONE)),
      `evidence: ${dir}: cannot be read (EISDIR)`,
    );
  });

  it("names a missing file and still reports the other specs' reasons", () => {
    const p = spec("## Design\n\nd");
    expectRefused(
      list("/nope/a-design.md", p),
      "evidence: /nope/a-design.md: no such file",
      expect.stringContaining(`${p}: no '## Proof obligations' section`),
    );
  });
});

const ob = (id: string, title: string, parts: Record<string, string>) =>
  `### ${id} — ${title}\n\n${Object.entries(parts)
    .map(([k, v]) => `- **${k}:** ${v}`)
    .join("\n")}\n`;
const FULL = { Claim: "c", Reference: "r", Method: "m", "Pass rule": "p", Artefact: "a" };
const section = (...obs: string[]) => `## Proof obligations\n\n${obs.join("\n")}`;

describe("evidence list — obligations", () => {
  it("prints one line per obligation, a dash for no kind", () => {
    const p = spec(
      section(
        ob("O1", "The list filters by tag", FULL),
        ob("O2", "Export runs — end to end", { ...FULL, Tools: "command: node" }),
      ) + "\n## Later\n\nx",
    );
    expectOk(list(p), "O1\t-\tThe list filters by tag\nO2\t-\tExport runs — end to end\n");
  });

  it("joins continuation lines and ignores prose between bullets", () => {
    const p = spec(
      "## Proof obligations\n\n### O1 — T\n\nA note.\n\n- **Claim:** first\n  second\n- **Reference:** r\n- **Method:** m\n- **Pass rule:** p\n- **Artefact:** a\n\n#### Detail\n",
    );
    expectOk(list(p), "O1\t-\tT\n");
  });

  it("refuses each missing part by name, in order", () => {
    const p = spec(section(ob("O3", "T", { Claim: "c", Method: "m", Artefact: " " })));
    expectRefused(
      list(p),
      "evidence: O3: missing part 'Reference'",
      "evidence: O3: missing part 'Pass rule'",
      "evidence: O3: missing part 'Artefact'",
    );
  });

  it("refuses an unknown part and a part written twice", () => {
    const p = spec(section(ob("O1", "T", { ...FULL, Passrule: "x" }) + "- **Claim:** again\n"));
    expectRefused(
      list(p),
      "evidence: O1: unknown part 'Passrule'",
      "evidence: O1: part 'Claim' written twice",
    );
  });

  it("refuses a heading out of form", () => {
    for (const h of ["### O01 — T", "### O0 — T", "### O1 - T", "### O1 —", "### Notes"]) {
      const p = spec(`## Proof obligations\n\n${h}\n\n- **Claim:** c`);
      expectRefused(
        list(p),
        `evidence: ${p}: heading '${h}' is out of form — use '### O<N> — <claim>', <N> a positive integer without leading zeros`,
      );
    }
  });

  it("refuses an id declared in two specs", () => {
    const a = spec(section(ob("O1", "A", FULL)));
    const b = spec(section(ob("O1", "B", FULL), ob("O2", "C", FULL)));
    expectRefused(list(a, b), `evidence: O1: declared more than once (${a}, ${b})`);
    expectOk(list(a, spec(section(ob("O2", "C", FULL))), spec(NONE)), "O1\t-\tA\nO2\t-\tC\n");
  });

  it("ignores headings inside a fence", () => {
    const fence = "```\n### O9 — quoted\n\n- **Claim:** quoted\n## Evidence\n```\n";
    const p = spec(
      `## Design\n\n${fence}\n${section(ob("O1", "T", FULL), fence, ob("O2", "U", FULL))}`,
    );
    expectOk(list(p), "O1\t-\tT\nO2\t-\tU\n");
    expectOk(list(spec(`## Design\n\n${fence}\n${NONE}`)), "none\n");
  });

  it("refuses a fence still open at the end of the section, unclosed or nested", () => {
    const unclosed = spec(section(ob("O1", "T", FULL), "```\nquoted\n", ob("O2", "U", FULL)));
    const nested = spec(
      section(ob("O1", "T", FULL), "````md\n```sh\ninner\n```\n", ob("O2", "U", FULL)),
    );
    for (const p of [unclosed, nested])
      expectRefused(
        list(p),
        `evidence: ${p}: a fenced block in '## Proof obligations' is still open at the end of the section — close it, or use a different fence for a block quoted inside another`,
      );
  });

  it("closes a fence only on the same character, at least as long, with no info string", () => {
    const inner = "```bash\n## install\n```\n";
    for (const [open, close] of [
      ["````md", "````"],
      ["~~~md", "~~~"],
    ]) {
      const p = spec(
        section(ob("O1", "T", FULL), `${open}\n${inner}${close}\n`, ob("O2", "U", FULL)),
      );
      expectOk(list(p), "O1\t-\tT\nO2\t-\tU\n");
    }
  });

  it("a quoted none-form section inside a fence is not the section", () => {
    const p = spec(
      `## Design\n\n~~~md\n\`\`\`\n${NONE}\n~~~\n\n${section(ob("O1", "T", FULL))}\n~~~text\n\`\`\`\n~~~\n`,
    );
    expectOk(list(p), "O1\t-\tT\n");
  });

  it("a level-1 or level-2 heading ends the section", () => {
    const p = spec(`${section(ob("O1", "T", FULL))}\n# Appendix\n\n### Notes\n`);
    expectOk(list(p), "O1\t-\tT\n");
  });

  it("ignores any trailing whitespace on a heading, tabs included", () => {
    expectOk(list(spec(NONE.replace("## Proof obligations", "## Proof obligations\t "))), "none\n");
    expectOk(list(spec(section(ob("O1", "T\t", FULL)))), "O1\t-\tT\n");
  });

  it("reads a spec given twice, under any spelling, once", () => {
    const p = spec(section(ob("O1", "T", FULL)));
    const rel = join(".", relative(process.cwd(), p));
    for (const args of [
      [p, p],
      [p, `./${relative(process.cwd(), p)}`],
      [p, rel],
    ])
      expectOk(list(...args), "O1\t-\tT\n");
  });

  it("prints each obligation's reasons together: unknown parts, parts written twice, missing parts", () => {
    const p = spec(
      section(
        ob("O1", "T", { Claim: "c", Bogus: "x" }) + "- **Claim:** again\n",
        ob("O2", "U", { ...FULL, Other: "y" }),
      ),
    );
    expectRefused(
      list(p),
      "evidence: O1: unknown part 'Bogus'",
      "evidence: O1: part 'Claim' written twice",
      "evidence: O1: missing part 'Reference'",
      "evidence: O1: missing part 'Method'",
      "evidence: O1: missing part 'Pass rule'",
      "evidence: O1: missing part 'Artefact'",
      "evidence: O2: unknown part 'Other'",
    );
  });

  it("refuses the none form beside an obligation", () => {
    const p = spec(`${NONE}\n\n${ob("O1", "T", FULL)}`);
    expectRefused(
      list(p),
      `evidence: ${p}: 'None beyond the tests.' and an obligation in one section`,
    );
  });

  it("reads a CRLF obligation", () => {
    const p = spec(section(ob("O1", "T", FULL)));
    writeFileSync(p, readFileSync(p, "utf8").replace(/\n/g, "\r\n"));
    expectOk(list(p), "O1\t-\tT\n");
  });
});

const KIND =
  "- **Method:** Screenshot the screen and read each element's computed style.\n- **Pass rule:** every value equal.\n- **Artefact:** before and after screenshots, one table row per element.\n- **Tools:** command: node, tool: mcp__figma__*\n- **Applies when:** any change to a screen.\n- **Touches:** next-env.d.ts\n";
const agents = (body: string) => {
  const p = join(mkdtempSync(join(tmpdir(), "kinds-")), "AGENTS.md");
  writeFileSync(p, body);
  return p;
};
const byKind = () =>
  spec(section(ob("O1", "Settings matches", { Kind: "figma-match", Claim: "c", Reference: "r" })));
const USAGE =
  "evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...";

describe("evidence list — kinds", () => {
  it("fills Method, Pass rule and Artefact from a kind in AGENTS.md", () => {
    const k = agents(
      `# A\n\n## Evidence kinds\n\n### figma-match\n\n${KIND}\n## Local gates\n\n### not-a-kind\n`,
    );
    expectOk(list("--kinds-file", k, byKind()), "O1\tfigma-match\tSettings matches\n");
  });

  it("a quoted '## Evidence kinds' inside a fence is not the real one", () => {
    const k = agents(
      `# A\n\n~~~md\n\`\`\`\n## Evidence kinds\n\n### figma-match\n\n- **Method:** weak\n~~~\n\n## Evidence kinds\n\n### figma-match\n\n${KIND}\n~~~text\n\`\`\`\n~~~\n`,
    );
    expectOk(list("--kinds-file", k, byKind()), "O1\tfigma-match\tSettings matches\n");
  });

  it("refuses a kind the repository does not define, naming where it looked", () => {
    const p = byKind();
    const k = agents("# A\n\n## Local gates\n");
    expectRefused(
      list("--kinds-file", k, p),
      `evidence: O1: kind 'figma-match' is not defined in ${k}`,
    );
    expectRefused(
      list("--kinds-file", "/nope/AGENTS.md", p),
      "evidence: O1: kind 'figma-match' is not defined in /nope/AGENTS.md",
    );
    expectRefused(
      list(p),
      "evidence: O1: kind 'figma-match' is not defined in this repository (no kinds source given)",
    );
  });

  it("still needs the parts neither the obligation nor the kind gives", () => {
    const k = agents("## Evidence kinds\n\n### figma-match\n\n- **Method:** m\n");
    const p = spec(section(ob("O1", "T", { Kind: "figma-match", Claim: "c", "Pass rule": "p" })));
    expectRefused(
      list("--kinds-file", k, p),
      "evidence: O1: missing part 'Reference'",
      "evidence: O1: missing part 'Artefact'",
    );
  });

  it("refuses a kind heading that is not kebab-case and a kind defined twice", () => {
    const k = agents(
      `## Evidence kinds\n\n### Figma Match\n\n${KIND}\n### a-kind\n\n${KIND}\n### a-kind\n\n${KIND}`,
    );
    expectRefused(
      list("--kinds-file", k, spec(NONE)),
      `evidence: ${k}: kind heading '### Figma Match' is not kebab-case`,
      `evidence: ${k}: kind 'a-kind' defined more than once`,
    );
  });

  it("reads kinds from evidence-kind facts written by the memory module, and no other fact", () => {
    const dir = mkdtempSync(join(tmpdir(), "kinds-dir-"));
    writeFact(dir, {
      name: "figma-match",
      description: "Design match",
      type: "evidence-kind",
      body: KIND,
    });
    writeFact(dir, { name: "other-kind", description: "A quirk", type: "quirk", body: KIND });
    expectOk(list("--kinds-dir", dir, byKind()), "O1\tfigma-match\tSettings matches\n");
    const p = spec(section(ob("O1", "T", { Kind: "other-kind", Claim: "c", Reference: "r" })));
    expectRefused(
      list("--kinds-dir", dir, p),
      `evidence: O1: kind 'other-kind' is not defined in ${dir}`,
    );
    expectRefused(
      list("--kinds-dir", join(dir, "absent"), p),
      expect.stringContaining("is not defined in"),
    );
  });

  it("refuses both kinds options together", () => {
    expectRefused(list("--kinds-file", "a", "--kinds-dir", "b", spec(NONE)), USAGE);
  });

  it("a single option needs a value; an empty string is one", () => {
    expectRefused(list(byKind(), "--kinds-file"), USAGE); // the last argument
    expectRefused(list("--kinds-file", "--kinds-dir", "b", byKind()), USAGE); // the next argument is an option, not a value
    // "" is a value: a directory that does not exist, so no kinds — a refusal of the subcommand's, not a usage error
    expectRefused(
      list("--kinds-dir", "", byKind()),
      expect.stringContaining("O1: kind 'figma-match' is not defined in"),
    );
  });
});

describe("evidence list — the fixtures", () => {
  it("the spec fixture declares one sound and one unsound obligation; the mode fixtures say none", () => {
    const f = (n: string) => join(process.cwd(), "templates/claude/fixtures", n);
    expectOk(
      list(f("spec-fixture-design.md")),
      "O1\t-\tFiltering by a tag shows only rows carrying it\nO2\t-\tThe tag input feels fast\n",
    );
    expectOk(
      list(f("spec-fixture-elaborate-design.md"), f("spec-fixture-complete-design.md")),
      "none\n",
    );
  });
});
