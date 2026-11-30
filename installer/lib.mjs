// Shared code for every installer script. Zero dependencies; Node 20+.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const TESTING_ORDER = ["e2e", "tiers", "ci", "hooks", "effective-date"];
export const OWNED_DIRS = ["scripts/hitl", ".claude/fixtures"];
export const MANIFEST_PATH = ".hitl/manifest.json";
/** Where the manifest lived before 0.3.0. */
export const OLD_MANIFEST_PATH = ".claude/hitl.json";
export const DOCTRINE_PATH = ".hitl/HITL.md";
/** The CLAUDE.md line that imports the doctrine, and the one it replaced in 0.3.0. */
export const CLAUDE_LINE = "@.hitl/HITL.md";
export const OLD_CLAUDE_LINE = "@HITL.md";
/** Owned files that moved: `from` is the path before 0.3.0, `to` the path since. */
export const MOVES = [
  { from: "HITL.md", to: ".hitl/HITL.md" },
  { from: ".claude/review-context.md", to: ".hitl/review-context.md" },
];
export const DEFAULT_CHOICES = { provider: "github", testing: [], gates: [] };
/** The code hosts hitl has a backend for: the only values `provider` may take. */
export const PROVIDERS = ["github", "gitlab"];

// Argument parsing and output shared by the installer CLIs. `--name value` pairs; names in
// `booleans` take no value. Returns null on any malformed argv so the caller prints usage.
export function parseArgs(argv, booleans = []) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith("--")) return null;
    const name = key.slice(2);
    if (booleans.includes(name)) {
      args[name] = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) return null;
    args[name] = value;
    i += 1;
  }
  return args;
}

/** Print one JSON document and exit with the code. Exit: 0 ok · 1 usage · 2 error · 3 refused. */
export function emit({ code, out }) {
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  process.exit(code);
}

const AGENTS = [
  "spec-reviewer",
  "plan-reviewer",
  "slice-reviewer",
  "implementer",
  "fixer",
  "handover",
  "adversarial-reviewer",
  "security-reviewer",
  "evidence",
];
const COMMANDS = [
  "review-spec",
  "review-plan",
  "review-slice",
  "handover",
  "implement-stack",
  "umbrella-pr",
];
const FIXTURES = [
  "spec-fixture-design.md",
  "spec-fixture-elaborate-design.md",
  "spec-fixture-complete-design.md",
  "plans/2026-09-06-spec-fixture-slice-1-schema.md",
  "plans/2026-09-06-spec-fixture-slice-2-api.md",
  "slice/slice-fixture.patch",
  "slice/2026-09-06-slice-fixture-slice-1-tag-export.md",
  "evidence/objective.json",
  "evidence/count.sh",
];

/** The owned files for a set of choices. `template` is relative to templates/; null = composed. */
export function ownedFiles(choices) {
  const files = [
    { repoPath: DOCTRINE_PATH, template: null, executable: false },
    ...AGENTS.map((a) => ({
      repoPath: `.claude/agents/${a}.md`,
      template: `claude/agents/${a}.md`,
      executable: false,
    })),
    ...COMMANDS.map((c) => ({
      repoPath: `.claude/commands/${c}.md`,
      template: `claude/commands/${c}.md`,
      executable: false,
    })),
    {
      repoPath: ".claude/hooks/unreviewed-artifact.sh",
      template: "claude/hooks/unreviewed-artifact.sh",
      executable: true,
    },
    {
      repoPath: ".hitl/review-context.md",
      template: "claude/review-context.md",
      executable: false,
    },
    ...FIXTURES.map((f) => ({
      repoPath: `.claude/fixtures/${f}`,
      template: `claude/fixtures/${f}`,
      executable: false,
    })),
    { repoPath: "scripts/hitl/pr.sh", template: "scripts/pr.sh", executable: true },
    { repoPath: "scripts/hitl/wipe.mjs", template: "scripts/wipe-core.mjs", executable: true },
    {
      repoPath: "scripts/hitl/review-mode.sh",
      template: "scripts/review-mode.sh",
      executable: true,
    },
    { repoPath: "scripts/hitl/ticket.sh", template: "scripts/ticket.sh", executable: true },
    { repoPath: "scripts/hitl/evidence.mjs", template: "scripts/evidence.mjs", executable: true },
    {
      repoPath: "scripts/hitl/backend.sh",
      template: `scripts/backends/${choices.provider}.sh`,
      executable: true,
    },
  ];
  if (choices.provider === "gitlab") {
    files.push(
      {
        repoPath: "scripts/hitl/gitlab.mjs",
        template: "scripts/backends/gitlab.mjs",
        executable: true,
      },
      { repoPath: "scripts/hitl/host.mjs", template: "scripts/host.mjs", executable: false },
    );
  }
  return files;
}

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

export function pluginVersion(pluginRoot) {
  const p = join(pluginRoot, ".claude-plugin/plugin.json");
  return JSON.parse(readFileSync(p, "utf8")).version;
}

/** Compare two dotted versions numerically: -1, 0 or 1. */
export function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * A changelog's `## ` sections, in file order: `version` is the heading text trimmed, `text`
 * the body up to the next `## ` heading, trimmed. Lines before the first heading are ignored.
 */
export function changelogSections(text) {
  const sections = [];
  let current = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) {
      current = { version: line.slice(3).trim(), lines: [] };
      sections.push(current);
    } else if (current) current.lines.push(line);
  }
  return sections.map((s) => ({ version: s.version, text: s.lines.join("\n").trim() }));
}

/**
 * The released sections after `recorded` up to and including `latest`, newest first, empty
 * bodies dropped. `Unreleased` and any heading that is not a plain x.y.z version are left out.
 */
export function notesBetween(sections, recorded, latest) {
  return sections
    .filter(
      (s) =>
        /^\d+\.\d+\.\d+$/.test(s.version) &&
        s.text !== "" &&
        compareVersions(s.version, recorded) > 0 &&
        compareVersions(s.version, latest) <= 0,
    )
    .sort((a, b) => compareVersions(b.version, a.version))
    .map((s) => ({ version: s.version, text: s.text }));
}

export function readManifest(repoRoot) {
  const p = join(repoRoot, MANIFEST_PATH);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
}

/** Which layout a repository is on: `current` (.hitl/), `old` (before 0.3.0) or `none`. */
export function layoutOf(repoRoot) {
  if (existsSync(join(repoRoot, MANIFEST_PATH))) return "current";
  if (existsSync(join(repoRoot, OLD_MANIFEST_PATH))) return "old";
  return "none";
}

/** The manifest of whichever layout the repository is on, with its path; null for `none`. */
export function readManifestOf(repoRoot) {
  const layout = layoutOf(repoRoot);
  if (layout === "none") return null;
  const path = layout === "current" ? MANIFEST_PATH : OLD_MANIFEST_PATH;
  return { manifest: JSON.parse(readFileSync(join(repoRoot, path), "utf8")), path, layout };
}
export const THIS_REPO_CHOICES = {
  provider: "github",
  testing: [],
  gates: ["pnpm test", "pnpm format:check"],
};

/** HITL.md = the core doctrine, then "## Testing and gates" + the chosen fragments in TESTING_ORDER. */
export function composeHitl(pluginRoot, testing) {
  const core = readFileSync(join(pluginRoot, "templates/HITL.md"), "utf8");
  const chosen = TESTING_ORDER.filter((t) => testing.includes(t));
  if (chosen.length === 0) return core;
  const fragments = chosen.map((t) =>
    readFileSync(join(pluginRoot, `templates/testing/${t}.md`), "utf8").trimEnd(),
  );
  return `${core.trimEnd()}\n\n<!-- hitl:knob testing-rules -->\n## Testing and gates\n\n${fragments.join("\n\n")}\n`;
}

export const MODES = ["installed", "no-install"];
const MODE_MARKER = /^<!-- hitl:mode (installed|no-install|end) -->$/;
const PREFIXED_COMMAND =
  /(?<![\w/.:-])\/(review-spec|review-plan|review-slice|handover|implement-stack|umbrella-pr)(?![\w/-])/g;
const PREFIXED_AGENT =
  /`(spec-reviewer|plan-reviewer|slice-reviewer|implementer|fixer|handover|adversarial-reviewer|security-reviewer|evidence)`/g;

/**
 * Resolve `<!-- hitl:mode installed|no-install|end -->` blocks for one mode. Each marker sits
 * alone on its line and is removed with its newline; either branch may be absent; blocks do
 * not nest. An unclosed, nested or stray marker throws. In no-install mode the workflow command
 * and agent names are then prefixed with `hitl:`.
 */
export function renderMode(text, mode) {
  if (!MODES.includes(mode)) throw new Error(`hitl:mode: unknown mode ${mode}`);
  const out = [];
  let branch = null; // null outside a block; otherwise the branch being read
  let seen = [];
  let line = 0;
  for (const l of text.split("\n")) {
    line += 1;
    const m = l.match(MODE_MARKER);
    if (!m) {
      if (branch === null || branch === mode) out.push(l);
      continue;
    }
    const kind = m[1];
    if (kind === "end") {
      if (branch === null) throw new Error(`hitl:mode: end without a block at line ${line}`);
      branch = null;
      seen = [];
      continue;
    }
    if (seen.includes(kind))
      throw new Error(`hitl:mode: nested or repeated ${kind} block at line ${line}`);
    branch = kind;
    seen.push(kind);
  }
  if (branch !== null) throw new Error(`hitl:mode: unclosed ${branch} block`);
  let result = out.join("\n");
  if (mode === "no-install") {
    result = result.replace(PREFIXED_COMMAND, "/hitl:$1").replace(PREFIXED_AGENT, "`hitl:$1`");
  }
  return result;
}

/** Every owned file rendered for the choices: repoPath -> { content, executable }. */
export function renderAll(pluginRoot, choices) {
  const out = new Map();
  for (const f of ownedFiles(choices)) {
    const content = renderMode(
      f.template === null
        ? composeHitl(pluginRoot, choices.testing)
        : readFileSync(join(pluginRoot, "templates", f.template), "utf8"),
      "installed",
    );
    out.set(f.repoPath, { content, executable: f.executable });
  }
  return out;
}

/** The agents and commands the plugin renders for no-install mode, as their slices land. */
const PLUGIN_AGENTS = [
  "spec-reviewer",
  "plan-reviewer",
  "handover",
  "implementer",
  "fixer",
  "slice-reviewer",
  "adversarial-reviewer",
  "security-reviewer",
  "evidence",
];
const PLUGIN_COMMANDS = [
  "review-spec",
  "review-plan",
  "handover",
  "implement-stack",
  "review-slice",
  "umbrella-pr",
];

/**
 * The files the plugin ships for no-install mode, rendered from templates/ into the plugin tree.
 * `template` is relative to templates/; "HITL.md" is the core doctrine (no testing fragments).
 */
export function pluginFiles() {
  return [
    { pluginPath: "doctrine/HITL.md", template: "HITL.md", executable: false },
    ...PLUGIN_AGENTS.map((a) => ({
      pluginPath: `agents/${a}.md`,
      template: `claude/agents/${a}.md`,
      executable: false,
    })),
    ...PLUGIN_COMMANDS.map((c) => ({
      pluginPath: `commands/${c}.md`,
      template: `claude/commands/${c}.md`,
      executable: false,
    })),
    { pluginPath: "runtime/pr/pr.sh", template: "scripts/pr.sh", executable: true },
    {
      pluginPath: "runtime/pr/backend.sh",
      template: "scripts/backends/dispatch.sh",
      executable: true,
    },
    {
      pluginPath: "runtime/pr/backend-github.sh",
      template: "scripts/backends/github.sh",
      executable: true,
    },
    {
      pluginPath: "runtime/pr/backend-gitlab.sh",
      template: "scripts/backends/gitlab.sh",
      executable: true,
    },
    {
      pluginPath: "runtime/pr/gitlab.mjs",
      template: "scripts/backends/gitlab.mjs",
      executable: true,
    },
    { pluginPath: "runtime/pr/host.mjs", template: "scripts/host.mjs", executable: false },
    { pluginPath: "runtime/evidence.mjs", template: "scripts/evidence.mjs", executable: true },
    { pluginPath: "runtime/review-mode.sh", template: "scripts/review-mode.sh", executable: true },
    { pluginPath: "runtime/ticket.sh", template: "scripts/ticket.sh", executable: true },
    { pluginPath: "runtime/wipe-core.mjs", template: "scripts/wipe-core.mjs", executable: true },
  ];
}

/**
 * Every plugin file rendered in no-install mode: pluginPath -> { content, executable }. Only
 * Markdown templates are mode-rendered; every other template is copied byte for byte.
 */
export function renderPlugin(pluginRoot) {
  const out = new Map();
  for (const f of pluginFiles()) {
    const text = readFileSync(join(pluginRoot, "templates", f.template), "utf8");
    const content = f.template.endsWith(".md") ? renderMode(text, "no-install") : text;
    out.set(f.pluginPath, { content, executable: f.executable });
  }
  return out;
}

export const BLOCK_START = "<!-- hitl:start -->";
export const BLOCK_END = "<!-- hitl:end -->";

function withTrailingNewline(text) {
  return text === "" || text.endsWith("\n") ? text : `${text}\n`;
}

/** Append a marked block to a file's text; a file already carrying the markers is left alone. */
export function withMarkerBlock(existing, block) {
  if (existing !== null && existing.includes(BLOCK_START))
    return { text: existing, changed: false };
  const base = existing === null ? "" : withTrailingNewline(existing);
  const gap = base === "" ? "" : "\n";
  return { text: `${base}${gap}${BLOCK_START}\n${block.trimEnd()}\n${BLOCK_END}\n`, changed: true };
}

/** Replace what sits between the markers with the current block; text without them is left alone. */
export function replaceMarkerBlock(existing, block) {
  const start = existing.indexOf(BLOCK_START);
  const end = existing.indexOf(BLOCK_END);
  if (start === -1 || end < start) return { text: existing, changed: false };
  const text = `${existing.slice(0, start)}${BLOCK_START}\n${block.trimEnd()}\n${existing.slice(end)}`;
  return { text, changed: text !== existing };
}

/** Append the doctrine's import line to CLAUDE.md; recognised and left alone on a re-run. */
export function withClaudeLine(existing) {
  if (existing !== null && existing.split("\n").includes(CLAUDE_LINE)) {
    return { text: existing, changed: false };
  }
  const base = existing === null ? "" : withTrailingNewline(existing);
  const gap = base === "" ? "" : "\n";
  return { text: `${base}${gap}${CLAUDE_LINE}\n`, changed: true };
}

/**
 * Point CLAUDE.md's doctrine import at the new path. A line exactly `@HITL.md` becomes
 * `@.hitl/HITL.md`, or is dropped when that line is already there (`rewritten`); only the new
 * line is `current`; neither, or no file, is `absent` and the text is left alone. Never adds a line.
 */
export function rewriteClaudeLine(text) {
  if (text === null) return { text: null, state: "absent" };
  // A CRLF file's lines end in `\r`: compared without it, and kept on the line rewritten.
  const lines = text.split("\n");
  const bare = (l) => l.replace(/\r$/, "");
  const hasNew = lines.some((l) => bare(l) === CLAUDE_LINE);
  if (!lines.some((l) => bare(l) === OLD_CLAUDE_LINE))
    return { text, state: hasNew ? "current" : "absent" };
  const next = hasNew
    ? lines.filter((l) => bare(l) !== OLD_CLAUDE_LINE)
    : lines.map((l) =>
        bare(l) === OLD_CLAUDE_LINE ? CLAUDE_LINE + l.slice(OLD_CLAUDE_LINE.length) : l,
      );
  return { text: next.join("\n"), state: "rewritten" };
}

/** Every `` `HITL.md` `` in a README block becomes `` `.hitl/HITL.md` ``; idempotent. */
export function rewriteReadmeBlockPaths(block) {
  return block.split("`HITL.md`").join("`.hitl/HITL.md`");
}

/** Merge the Stop hook entry into settings.json text; other hooks and keys are kept. Throws on bad JSON. */
export function mergeSettings(existingText, hookEntry) {
  const settings = existingText === null ? {} : JSON.parse(existingText);
  settings.hooks ??= {};
  settings.hooks.Stop ??= [];
  const present = JSON.stringify(settings.hooks.Stop).includes("unreviewed-artifact.sh");
  if (!present) settings.hooks.Stop.push({ hooks: [hookEntry] });
  return { text: `${JSON.stringify(settings, null, 2)}\n`, added: !present };
}

export function readmeBlock(version, provider = "github") {
  const hostPrerequisite =
    provider === "gitlab"
      ? "a `GITLAB_TOKEN` with the `api` scope (and `GITLAB_URL` for a self-hosted GitLab)"
      : "`gh`";
  return `## How changes land here

Every feature and bugfix follows a human-in-the-loop chain: brainstorm → spec → cold spec
review → plans → cold plan review → handover → stacked slice PRs, each implemented, reviewed
and fixed by subagents, with a human deciding at every gate. The doctrine is \`.hitl/HITL.md\`.

- Specs and plans live under \`docs/superpowers/\` for the life of a feature branch and
  leave through a generated wipe PR, merged last.
- \`.claude/\` (agents, commands, hook) and \`.hitl/\` (the doctrine, the reviewer context) are
  reviewed like code: change them by pull request.
- Installed by hitl ${version}. \`/hitl:diff\` shows what changed upstream since;
  \`/hitl:help\` explains the state of this install.
- Prerequisites: Claude Code with the superpowers plugin, \`git\`, ${hostPrerequisite}; \`/grill-me\` from
  Matt Pocock's skills is the recommended start for a feature whose shape is unclear.`;
}

export const NO_GATES_LINE =
  "none yet — the first TDD task adds the harness and names its command here";

/** The AGENTS.md block: local gates, plus the pilots list when effective-date is chosen. */
export function agentsBlock(gates, testing = []) {
  const lines = ["<!-- hitl:knob local-gates -->", "## Local gates", ""];
  if (gates.length === 0) lines.push(NO_GATES_LINE);
  else for (const g of gates) lines.push(`- \`${g}\``);
  if (testing.includes("effective-date")) {
    lines.push(
      "",
      "<!-- hitl:knob effective-date-pilots -->",
      "## Effective-date pilots",
      "",
      "- (none yet — name the area a new rule applies to first, one per line)",
    );
  }
  return lines.join("\n");
}

export function gitignoreBlock() {
  return `# hitl: review output, dry-run scratch space and design-session worktrees are never committed.
.claude/reviews/
.claude/fixtures/scratch/
.claude/settings.local.json
.claude/worktrees/`;
}

/**
 * Owned paths that already exist: directories for OWNED_DIRS, files for everything else, and
 * any file still at the old path of a move (a doctrine or reviewer context from before 0.3.0).
 */
export function collisions(repoRoot, choices) {
  const hits = OWNED_DIRS.filter((d) => existsSync(join(repoRoot, d)));
  for (const f of ownedFiles(choices)) {
    const insideOwnedDir = OWNED_DIRS.some((d) => f.repoPath.startsWith(`${d}/`));
    if (!insideOwnedDir && existsSync(join(repoRoot, f.repoPath))) hits.push(f.repoPath);
  }
  for (const m of MOVES) if (existsSync(join(repoRoot, m.from))) hits.push(m.from);
  return hits;
}

/** The manifest for a render: version, the recorded choices (never gates), sorted file hashes. */
export function manifestFor(version, choices, rendered) {
  const files = {};
  for (const p of [...rendered.keys()].sort()) files[p] = sha256(rendered.get(p).content);
  return {
    version,
    provider: choices.provider,
    testing: [...choices.testing],
    files,
  };
}

/** The repository's own files inside the three shared .claude/ directories: not owned, left alone. */
export function foreignFiles(repoRoot, choices) {
  const owned = new Set(ownedFiles(choices).map((f) => f.repoPath));
  const out = [];
  for (const dir of [".claude/agents", ".claude/commands", ".claude/hooks"]) {
    const abs = join(repoRoot, dir);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs)) {
      const rel = `${dir}/${name}`;
      if (!owned.has(rel)) out.push(rel);
    }
  }
  return out.sort();
}

/** The knobs /hitl:customize offers. Each has one or more `<!-- hitl:knob <id> -->` anchors. */
export const KNOBS = [
  "review-rounds",
  "severities",
  "reporting-cap",
  "file-tripwire",
  "small-lane",
  "effective-date-pilots",
  "local-gates",
  "pr-body-sections",
  "scare-anchors",
  "testing-rules",
];
/** Anchors emitted by code (agentsBlock, composeHitl) rather than present in a template file. */
export const GENERATED_KNOBS = ["local-gates", "effective-date-pilots", "testing-rules"];
