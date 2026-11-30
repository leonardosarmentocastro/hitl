// scripts/__tests__/evidence-tools.test.ts
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "templates/scripts/evidence.mjs");
const KINDS =
  "# A\n\n## Evidence kinds\n\n### figma-match\n\n- **Method:** kind method\n- **Pass rule:** kind rule\n- **Artefact:** kind artefact\n- **Tools:** command: node, tool: mcp__figma__*\n- **Touches:** next-env.d.ts, a/b.txt\n";
const ob = (n: number, parts: string) => `### O${n} — Claim ${n}\n\n${parts}\n`;
const OWN =
  "- **Claim:** c\n- **Reference:** r\n- **Method:** m\n- **Pass rule:** p\n- **Artefact:** a";

const fresh = () => mkdtempSync(join(tmpdir(), "ev-tools-"));
/** A spec whose `## Proof obligations` body is `body`. */
const spec = (body: string) => {
  const p = join(fresh(), "s-design.md");
  writeFileSync(p, `# S\n\n## Goal\n\ng\n\n## Proof obligations\n\n${body}\n\n## Non-goals\n\nx\n`);
  return p;
};
/** A plan whose header block says `**Proves:** <proves>`; null writes no line. */
const plan = (proves: string | null) => {
  const p = join(fresh(), "p.md");
  const line = proves === null ? "" : `**Proves:** ${proves}\n`;
  writeFileSync(p, `# P\n\n**Owns:** x.\n${line}\n## Task 1\n\nb\n`);
  return p;
};
const file = (name: string, text: string) => {
  const p = join(fresh(), name);
  writeFileSync(p, text);
  return p;
};
const run = (args: string[], env?: NodeJS.ProcessEnv, cwd?: string) =>
  spawnSync("node", [SCRIPT, "tools", ...args], { encoding: "utf8", env, cwd });

describe("evidence tools", () => {
  it("puts the obligation's parts over the kind's and keeps only what the plans prove", () => {
    const s = spec(
      ob(
        1,
        "- **Kind:** figma-match\n- **Claim:** c1\n- **Reference:** r1\n- **Method:** own method",
      ) + ob(2, OWN),
    );
    const p = plan("O1");
    const r = run(["--kinds-file", file("AGENTS.md", KINDS), "--specs", s, "--plans", p]);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe("");
    expect(JSON.parse(r.stdout)).toEqual({
      obligations: [
        {
          id: "O1",
          spec: s,
          plan: p,
          heading: "Claim 1",
          kind: "figma-match",
          claim: "c1",
          reference: "r1",
          method: "own method",
          passRule: "kind rule",
          artefact: "kind artefact",
          tools: [
            { type: "command", name: "node" },
            { type: "tool", name: "mcp__figma__*" },
          ],
          touches: ["next-env.d.ts", "a/b.txt"],
        },
      ],
      missingCommands: [],
      sessionTools: ["mcp__figma__*"],
    });
  });

  it("resolves the same kind from --kinds-dir", () => {
    const dir = mkdtempSync(join(tmpdir(), "ev-mem-"));
    writeFileSync(
      join(dir, "figma-match.md"),
      "---\nname: figma-match\ndescription: d\nmetadata:\n  type: evidence-kind\n---\n" +
        KINDS.split("### figma-match\n\n")[1],
    );
    const r = run([
      "--kinds-dir",
      dir,
      "--specs",
      spec(ob(1, "- **Kind:** figma-match\n- **Claim:** c\n- **Reference:** r")),
      "--plans",
      plan("O1"),
    ]);
    expect(JSON.parse(r.stdout).obligations[0]).toMatchObject({
      kind: "figma-match",
      method: "kind method",
      touches: ["next-env.d.ts", "a/b.txt"],
    });
  });

  it("an obligation without a kind carries its own Tools, kind null, touches empty", () => {
    const o = JSON.parse(
      run([
        "--specs",
        spec(ob(1, OWN + "\n- **Tools:** command: node, command: node")),
        "--plans",
        plan("O1"),
      ]).stdout,
    );
    expect(o.obligations[0]).toMatchObject({
      kind: null,
      tools: [{ type: "command", name: "node" }],
      touches: [],
    });
  });

  it("lists a command that is not on the PATH and still exits 0", () => {
    const bin = mkdtempSync(join(tmpdir(), "ev-bin-"));
    writeFileSync(join(bin, "here"), "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(bin, "noexec"), "x", { mode: 0o644 });
    const r = run(
      [
        "--specs",
        spec(ob(1, OWN + "\n- **Tools:** command: here, command: zz-absent, command: noexec")),
        "--plans",
        plan("O1"),
      ],
      { ...process.env, PATH: `/no/such/dir:${bin}:${dirname(process.execPath)}` },
    );
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).missingCommands).toEqual(["noexec", "zz-absent"]);
  });

  it("a slice that proves none has no obligations", () => {
    expect(JSON.parse(run(["--specs", spec(ob(1, OWN)), "--plans", plan("none")]).stdout)).toEqual({
      obligations: [],
      missingCommands: [],
      sessionTools: [],
    });
  });

  it("reads a plan without the line as proving none when every spec says none", () => {
    const r = run([
      "--specs",
      spec("None beyond the tests. Nothing to show."),
      "--plans",
      plan(null),
    ]);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe("");
    expect(JSON.parse(r.stdout)).toEqual({
      obligations: [],
      missingCommands: [],
      sessionTools: [],
    });
  });

  it("refuses a plan without the line when a spec declares an obligation, in the plan gate's words", () => {
    const p = plan(null);
    const r = run(["--specs", spec(ob(1, OWN)), "--plans", p]);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr.trim()).toBe(
      `evidence: ${p}: no '**Proves:**' line in its header block — add '**Proves:** none' or the ids this slice proves`,
    );
  });

  it.each([
    ["tool: *", "— '*' is allowed only as the last character, after at least one other"],
    ["tool: a*b", "— '*' is allowed only as the last character, after at least one other"],
    ["command: rm -rf /", "is not a bare program name"],
    ["command: ./x", "is not a bare program name"],
    ["playwright", "is neither 'command: <name>' nor 'tool: <name>'"],
  ])("refuses the Tools entry %s", (entry, reason) => {
    const s = spec(ob(1, OWN + `\n- **Tools:** command: node, ${entry}`));
    const r = run(["--specs", s, "--plans", plan("O1")]);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr.trim()).toBe(`evidence: ${s}: O1: Tools: '${entry}' ${reason}`);
  });

  // the Touches cases of the same refusal family: a kind's part, so they come through a kinds
  // file; run in a directory that has a `src/` folder
  it.each([".", "src", "/etc/passwd", "../x"])(
    "refuses the Touches path '%s' before any slice starts",
    (path) => {
      const cwd = mkdtempSync(join(tmpdir(), "ev-cwd-"));
      mkdirSync(join(cwd, "src"));
      const s = spec(ob(1, "- **Kind:** figma-match\n- **Claim:** c\n- **Reference:** r"));
      const r = run(
        [
          "--kinds-file",
          file("AGENTS.md", KINDS.replace("next-env.d.ts, a/b.txt", `next-env.d.ts, ${path}`)),
          "--specs",
          s,
          "--plans",
          plan("O1"),
        ],
        undefined,
        cwd,
      );
      expect(r.status).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr.trim()).toBe(
        `evidence: ${s}: O1: Touches: '${path}' must be a repository-relative file outside the evidence folder`,
      );
    },
  );

  it("list refuses a malformed Tools entry too, so the spec gate sees it", () => {
    const s = spec(ob(1, OWN + "\n- **Tools:** command: node, playwright"));
    const r = spawnSync("node", [SCRIPT, "list", s], { encoding: "utf8" });
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr.trim()).toBe(
      `evidence: ${s}: O1: Tools: 'playwright' is neither 'command: <name>' nor 'tool: <name>'`,
    );
    expect(
      spawnSync(
        "node",
        [SCRIPT, "list", spec(ob(1, OWN + "\n- **Tools:** command: node, tool: mcp__figma__*"))],
        { encoding: "utf8" },
      ).stdout,
    ).toBe("O1\t-\tClaim 1\n");
  });

  it("refuses a kind the repository does not define, and an id no spec declares", () => {
    const s = spec(ob(1, "- **Kind:** nope\n- **Claim:** c\n- **Reference:** r"));
    const a = run(["--specs", s, "--plans", plan("O1")]);
    expect(a.status).toBe(2);
    expect(a.stderr).toContain("O1");
    expect(a.stderr).toContain("nope");
    const p = plan("O9");
    const b = run(["--specs", spec(ob(1, OWN)), "--plans", p]);
    expect(b.stderr.trim()).toBe(`evidence: ${p}: proves O9, which no spec declares`);
  });
});
