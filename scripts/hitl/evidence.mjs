#!/usr/bin/env node
// evidence.mjs <subcommand> ... — read the proof obligations a spec declares.
//
// Subcommands:
//   list [--kinds-file <path> | --kinds-dir <dir>] <spec>...
//     Print one line per obligation, `O<N>\t<kind or ->\t<heading>`, specs in argument order and
//     obligations in document order; `none` when every spec is in the "none" form. A file given
//     twice, under any spelling, is read once.
//     --kinds-file: the kinds are the `### <kind-name>` (kebab-case) blocks under the file's
//       `## Evidence kinds` heading (an installed repository's AGENTS.md).
//     --kinds-dir: the kinds are the project-memory facts of the directory (every `*.md` but
//       MEMORY.md) whose frontmatter says `metadata.type: evidence-kind`; the fact's `name` is
//       the kind's, its body holds the bullets.
//     A missing file, heading or directory is no kinds. At most one kinds source.
//   check --specs <spec>... --plans <plan>...
//     Check that every obligation the specs declare is proved by exactly one plan, through the
//     `**Proves:**` line of the plan's header block (the lines before the first line starting
//     `## `). Print one line per plan, in argument order, `<plan>\t<ids joined by ",", in the
//     order written, or none>`. Takes no kinds source: it needs the ids only.
//     The line's value is `none` or ids `O<N>` separated by commas, each id once; surrounding
//     whitespace, a trailing `\r`, spaces around commas and one trailing period are ignored;
//     `none` and ids are case-sensitive. A plan without the line reads as `none` only when every
//     spec is in the "none" form. "No plan proves it" waits until every plan's line was read: it
//     is held back while a plan is missing, unreadable or refused. A plan given twice, under any
//     spelling, is read once.
//   tools [--kinds-file <path> | --kinds-dir <dir>] --specs <spec>... --plans <plan>...
//     Print one JSON document `{ obligations, missingCommands, sessionTools }`: every obligation
//     the plans prove, by id number, its kind applied, `tools` parsed into `{ type, name }`
//     entries and `touches` into paths; the `command:` names not on the PATH (a file with an
//     execute bit; nothing is run) and the `tool:` names, both unique and sorted. Exit 0 also
//     when a command is missing. A `Touches` path must be one repository-relative file outside
//     the evidence folder. `list` refuses a malformed `Tools` entry the same way.
//   render --results <results.json> --link-prefix <url prefix> [--objective <tools json>]
//          [--feature <feature> --slice <N>] [--needs-you]
//     Print the `## Evidence` block of a PR body, between the lines `<!-- evidence -->` and
//     `<!-- /evidence -->`, from the evidence agent's results.json alone. Every value is set as
//     inert text; every link is `<prefix>docs/superpowers/evidence/<feature>/slice-<N>/<path>`,
//     from the file's own `feature` and `slice`. --objective also refuses what the agent may not
//     deliver; --feature and --slice refuse a file that names another slice. --needs-you prints
//     only the `## Needs you` lines instead: one per failing or unmeasured row (five per
//     obligation, then a count), then each note, one line, its text after `- Evidence: ` inert.
//   salvage --results <results.json> --objective <tools json> --feature <feature> --slice <N>
//     Print, as JSON, the results of a run that was not usable twice, rebuilt from the
//     objective: every obligation in the objective's order and with its heading; one the file
//     holds whole and with at least one row keeps its artefacts and rows, every reason cleared;
//     any other has no rows. feature and slice are the given ones, repair is false, and the one
//     note names the obligations without rows. A missing or unreadable file keeps none.
//   summary --results <results.json>... [--pr <slice>=<ref>]... [--specs <spec>...]
//     Print the umbrella PR's `## Evidence` block, between the evidence markers, from the
//     slices' results.json files (each read as render reads it): one table row per obligation,
//     ordered by id number, with the PR that proved it (`--pr`, a ref like #12 or !12, else
//     `slice <N>`) and its rows passing out of the total (`not measured` for an obligation
//     without rows); every obligation the specs declare that no file reports gets the row
//     `| O<N> — <heading> | — | not proved |`, so it never drops out of the table. Then every
//     failing or unmeasured row, one `## Needs you` line each, the first 50 only, then
//     `… and <n> more — see the slice PRs`. A spec is read as `list` reads it; a spec out of
//     form is refused. A --pr for a slice no file has is ignored. Notes and the repair flag are
//     not shown.
//   splice --body <file> --block <file> [--needs-you <file> --old-needs-you <file>]
//     Print the PR body with the lines from `<!-- evidence -->` to `<!-- /evidence -->` replaced
//     by the block (a file that begins and ends with those lines, as render or summary print
//     it). A body without the markers gains the block before its first `<details>` line, or at
//     its end, one blank line from each neighbour. With --needs-you: in the body's
//     `## Needs you` section (before the fold, outside the markers, up to the next `## ` line,
//     marker or `<details>`), the lines `- O<N> · `, the lines `- Evidence: ` and the non-blank
//     lines of --old-needs-you are removed and the non-blank lines of --needs-you appended; a
//     section left empty goes with its heading; a missing one is created after `## Why` when
//     there is a line to write. Lines are compared without one trailing `\r`; lines written
//     take the body's line ending; every other byte is kept.
//   scan --folder <dir> [--env-file <file>]...
//     Refuse a folder that holds a symbolic link (never followed), or a text file (no NUL byte
//     in its first 8000 bytes) holding, as a plain substring, a value longer than eight
//     characters of an env file (`[export ]KEY=VALUE`; quotes removed). The value is never
//     printed. Exit 0 with no output when the folder is clean.
//   guard objective|commits|snapshot|verify ...
//     Checks on the git repository of the current directory. Exit 0: nothing on stdout or
//     stderr. Exit 2: one line per violation, every violation. git is run with an argument
//     list, never through a shell.
//     guard objective --base <commit> --head <commit> --specs <spec>... --plans <plan>...
//           [--kinds-file <path>]
//       The specs' `## Proof obligations` sections, the kinds file's `## Evidence kinds`
//       section (raw lines, found fence-aware) and every plan's `**Proves:**` lines are the
//       same at both commits; a path absent at a commit reads as empty text.
//     guard commits --base <commit> --head <commit> --folder <evidence folder> [--recorded <sha>]...
//       Every commit of base..head that touches the folder is one of the recorded ids; the
//       subject is never read.
//     guard snapshot --out <file> [--folder <evidence folder>] [--touches <path>]...
//       Restore the --touches paths HEAD tracks; with --folder, refuse a tracked file that
//       differs from HEAD outside the folder; then write `{ head, branch, settings, hooks,
//       config, untracked }` to --out.
//     guard verify --snapshot <file> --hash <blob id> --folder <evidence folder> [--touches <path>]...
//       Refuse a snapshot whose `git hash-object` is not --hash (the id recorded when it was
//       written). Restore the --touches paths again, then refuse a moved HEAD or branch, a
//       tracked file changed outside the folder, a new untracked file outside it, and a changed
//       .claude/settings.local.json, git hook or git config. Ignored files are never reported.
//     A --touches path must be one repository-relative file outside the folder; one refusal
//     restores nothing.
//
// Grammar. Every line loses its trailing whitespace (`\r`, spaces, tabs) before it is matched.
// Lines inside a fenced block are never headings, section starts, section ends or bullets. A
// fence opens on a line starting with three or more backticks or tildes and closes, as in
// CommonMark, only on a line of the same character, at least as long, with nothing after it.
//   section — a line `## Proof obligations` up to the next line starting `# ` or `## `.
//   "none" form — the section's first non-blank line starts with `None beyond the tests.`
//     (end of line or a space after it) and some non-blank text follows it.
//   obligation — `### O<N> — <claim heading text>` (an em dash with a space each side, <N> a
//     positive integer without leading zeros). Every `### ` line of the section must be one;
//     `#### ` and deeper, prose and anything before the first obligation are ignored.
//   parts — bullets `- **<Part>:** <text>`, continuation lines indented two spaces. An
//     obligation's parts: Kind, Claim, Reference, Method, Pass rule, Artefact, Tools; it needs
//     Claim, Reference, Method, Pass rule and Artefact. A part with empty text is missing.
//   ids — unique across every spec given.
//   kind — parts Method, Pass rule, Artefact, Tools, Applies when, Touches. An obligation that
//     names a kind takes Method, Pass rule, Artefact and Tools from it where it does not write
//     them itself; Claim and Reference are never taken from a kind.
//
// Exit 0: the result on stdout, nothing on stderr. Exit 2: one line per reason on stderr,
// nothing on stdout; every reason found in the run is printed.
//   evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...
//   evidence: <spec>: no such file
//   evidence: <spec>: no '## Proof obligations' section — add the heading and 'None beyond the tests.' with one sentence saying why
//   evidence: <spec>: more than one '## Proof obligations' section
//   evidence: <spec>: '## Proof obligations' holds no obligation — list them or write 'None beyond the tests.' with one sentence saying why
//   evidence: <spec>: 'None beyond the tests.' needs one sentence saying why
//   evidence: <spec>: 'None beyond the tests.' and an obligation in one section
//   evidence: <spec>: a fenced block in '## Proof obligations' is still open at the end of the section — close it, or use a different fence for a block quoted inside another
//   evidence: <spec or kinds file>: cannot be read (<error code>)
//   evidence: <spec>: heading '<the line>' is out of form — use '### O<N> — <claim>', <N> a positive integer without leading zeros
//   evidence: O<N>: declared more than once (<spec>, <spec>)
//   evidence: O<N>: missing part '<Part>'
//   evidence: O<N>: unknown part '<name>'
//   evidence: O<N>: part '<Part>' written twice
//   evidence: O<N>: kind '<name>' is not defined in <kinds file, kinds dir, or "this repository (no kinds source given)">
//   evidence: <kinds file>: kind heading '<the line>' is not kebab-case
//   evidence: <kinds source>: kind '<name>' defined more than once
//   evidence: usage: evidence.mjs check --specs <spec>... --plans <plan>...
//   evidence: <plan>: no such file
//   evidence: <plan>: no '**Proves:**' line in its header block — add '**Proves:** none' or the ids this slice proves
//   evidence: <plan>: malformed '**Proves:**' value '<value>' — use 'none' or ids like 'O1, O2'
//   evidence: <plan>: more than one '**Proves:**' line in its header block
//   evidence: <plan>: proves O<N>, which no spec declares
//   evidence: O<N>: no plan proves it
//   evidence: O<N>: proved by more than one plan — <plan>, <plan>
//   check prints a spec's refusal lines first, then each plan's in argument order, then the
//   obligations' by id number; while a spec is refused it judges no assignment.
//   evidence: usage: evidence.mjs tools [--kinds-file <path> | --kinds-dir <dir>] --specs <spec>... --plans <plan>...
//   evidence: <spec>: O<N>: Tools: '<entry>' is neither 'command: <name>' nor 'tool: <name>'
//   evidence: <spec>: O<N>: Tools: '<entry>' — '*' is allowed only as the last character, after at least one other
//   evidence: <spec>: O<N>: Tools: '<entry>' is not a bare program name
//   evidence: <spec>: O<N>: Touches: '<path>' must be a repository-relative file outside the evidence folder
//   evidence: usage: evidence.mjs render --results <results.json> --link-prefix <url prefix> [--objective <tools json>] [--feature <feature> --slice <N>] [--needs-you]
//   evidence: <results.json>: <where>: <reason>
//   evidence: --link-prefix: must end with '/'
//   evidence: usage: evidence.mjs salvage --results <results.json> --objective <tools json> --feature <feature> --slice <N>
//   evidence: --feature: must be kebab-case
//   evidence: --slice: must be a positive integer
//   evidence: usage: evidence.mjs summary --results <results.json>... [--pr <slice>=<ref>]... [--specs <spec>...]
//   evidence: summary: no results given
//   evidence: <results.json>: slice <N> given twice
//   evidence: <results.json>: O<N> is already reported by slice <M>
//   evidence: --pr <value>: expected <slice>=<ref> with a ref like #12 or !12
//   evidence: usage: evidence.mjs splice --body <file> --block <file> [--needs-you <file> --old-needs-you <file>]
//   evidence: <body>: evidence markers are unbalanced
//   evidence: <block>: not an evidence block
//   evidence: <body>: no '## Why' section to place '## Needs you' after
//   evidence: splice: --needs-you and --old-needs-you go together
//   evidence: usage: evidence.mjs scan --folder <dir> [--env-file <file>]...
//   evidence: <file>: symlink
//   evidence: <file>: holds the value of <KEY> from <env file>
//   evidence: usage: evidence.mjs guard objective|commits|snapshot|verify ...
//   evidence: <value>: not a commit
//   evidence: <path>: no such file at either commit
//   evidence: <spec>: the '## Proof obligations' section differs between the two commits
//   evidence: <kinds file>: the '## Evidence kinds' section differs between the two commits
//   evidence: <plan>: the '**Proves:**' line differs between the two commits
//   evidence: <sha>: touches <folder> and is not a recorded evidence commit
//   evidence: --touches <path>: must be a repository-relative file outside the evidence folder
//   evidence: <path>: uncommitted change before the evidence run
//   evidence: HEAD: moved from <old> to <new>
//   evidence: branch: changed from '<old>' to '<new>'
//   evidence: <path>: tracked file changed outside the evidence folder
//   evidence: <path>: new untracked file outside the evidence folder
//   evidence: <snapshot>: changed since it was recorded — the comparison cannot be trusted
//   evidence: .claude/settings.local.json: changed — most likely a permission answered with "don't ask again" during the run
//   evidence: <hook path>: git hook changed
//   evidence: git config: changed — a setting was added, removed or changed
//   evidence: unknown subcommand '<name>' — the subcommands are listed at the top of evidence.mjs
// This script imports nothing outside Node: it is copied alone into installed repositories.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";

const SECTION = "## Proof obligations";
const NONE = "None beyond the tests.";
const HEADING = /^### O([1-9][0-9]*) — (\S.*)$/;
const BULLET = /^- \*\*([^*]+):\*\*(?: (.*))?$/;
const OBLIGATION_PARTS = ["Kind", "Claim", "Reference", "Method", "Pass rule", "Artefact", "Tools"];
const REQUIRED = ["Claim", "Reference", "Method", "Pass rule", "Artefact"];
const KIND_PARTS = ["Method", "Pass rule", "Artefact", "Tools", "Applies when", "Touches"];
const FROM_KIND = ["Method", "Pass rule", "Artefact", "Tools"];
const KINDS_SECTION = "## Evidence kinds";
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const NO_SOURCE = "this repository (no kinds source given)";
const LIST_USAGE =
  "evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...";
const CHECK_USAGE = "evidence: usage: evidence.mjs check --specs <spec>... --plans <plan>...";
const PROVES = "**Proves:**";
const TOOLS_USAGE =
  "evidence: usage: evidence.mjs tools [--kinds-file <path> | --kinds-dir <dir>] --specs <spec>... --plans <plan>...";
const EVIDENCE_ROOT = "docs/superpowers/evidence";
const RENDER_USAGE =
  "evidence: usage: evidence.mjs render --results <results.json> --link-prefix <url prefix> [--objective <tools json>] [--feature <feature> --slice <N>] [--needs-you]";
const SALVAGE_USAGE =
  "evidence: usage: evidence.mjs salvage --results <results.json> --objective <tools json> --feature <feature> --slice <N>";
const GUARD_USAGE = "evidence: usage: evidence.mjs guard objective|commits|snapshot|verify ...";
const OBJECTIVE_USAGE =
  "evidence: usage: evidence.mjs guard objective --base <commit> --head <commit> --specs <spec>... --plans <plan>... [--kinds-file <path>]";
const COMMITS_USAGE =
  "evidence: usage: evidence.mjs guard commits --base <commit> --head <commit> --folder <evidence folder> [--recorded <sha>]...";
const SNAPSHOT_USAGE =
  "evidence: usage: evidence.mjs guard snapshot --out <file> [--folder <evidence folder>] [--touches <path>]...";
const VERIFY_USAGE =
  "evidence: usage: evidence.mjs guard verify --snapshot <file> --hash <blob id> --folder <evidence folder> [--touches <path>]...";
const SETTINGS = ".claude/settings.local.json";
const SCAN_USAGE = "evidence: usage: evidence.mjs scan --folder <dir> [--env-file <file>]...";
const SUMMARY_USAGE =
  "evidence: usage: evidence.mjs summary --results <results.json>... [--pr <slice>=<ref>]... [--specs <spec>...]";
const SUMMARY_CAP = 50;
const SPLICE_USAGE =
  "evidence: usage: evidence.mjs splice --body <file> --block <file> [--needs-you <file> --old-needs-you <file>]";
const OPEN_MARK = "<!-- evidence -->";
const CLOSE_MARK = "<!-- /evidence -->";
const MAX_ROWS = 40;
const STATUSES = ["pass", "fail", "not-measured"];
const MARKS = { pass: "✓", fail: "✗", "not-measured": "–" };
const NOTE_PREFIX = "- Evidence: ";
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

class UsageError extends Error {}

/** A text's lines, each without its trailing whitespace. */
function linesOf(text) {
  return text.split("\n").map((l) => l.replace(/\s+$/, ""));
}

/** The file's lines, each without its trailing whitespace. */
function readLines(path) {
  return linesOf(readFileSync(path, "utf8"));
}

/** The reason a file that exists cannot be read (a directory, no permission). */
const unreadable = (path, e) => `evidence: ${path}: cannot be read (${e.code ?? e.message})`;

/** The fence a line opens (its character and run length), or null. */
function fenceOf(line) {
  const m = line.match(/^(`{3,}|~{3,})/);
  return m ? { char: m[1][0], length: m[1].length } : null;
}

/** Whether `line` closes `open`: the same character, at least as long, nothing after it. */
function closes(line, open) {
  const m = line.match(/^(`{3,}|~{3,})$/);
  return m !== null && m[1][0] === open.char && m[1].length >= open.length;
}

/**
 * Each section headed by the line `heading`; `body` has every fenced line blanked. `open` is
 * true on a section a fence is still open at the end of (unclosed, or nested so that it is).
 */
function sectionsOf(lines, heading) {
  const sections = [];
  let current = null;
  let fenced = null;
  lines.forEach((line, i) => {
    if (fenced) {
      if (closes(line, fenced)) fenced = null;
      if (current) current.body.push("");
      return;
    }
    const open = fenceOf(line);
    if (open) {
      fenced = open;
      if (current) current.body.push("");
      return;
    }
    if (line.startsWith("# ") || line.startsWith("## ")) {
      current = null;
      if (line === heading) {
        current = { start: i, body: [] };
        sections.push(current);
      }
      return;
    }
    if (current) current.body.push(line);
  });
  if (fenced && current) current.open = true;
  return sections;
}

/** The section of one spec: whether it is in the "none" form, its obligations, its errors. */
function parseSpec(path) {
  const result = { path, none: false, obligations: [], errors: [], general: [] };
  const fail = (line) => {
    result.errors.push(line);
    result.general.push(line);
  };
  if (!existsSync(path)) {
    fail(`evidence: ${path}: no such file`);
    return result;
  }
  let lines;
  try {
    lines = readLines(path);
  } catch (e) {
    fail(unreadable(path, e));
    return result;
  }
  const sections = sectionsOf(lines, SECTION);
  if (sections.length === 0) {
    fail(
      `evidence: ${path}: no '${SECTION}' section — add the heading and '${NONE}' with one sentence saying why`,
    );
    return result;
  }
  if (sections.length > 1) {
    fail(`evidence: ${path}: more than one '${SECTION}' section`);
    return result;
  }
  if (sections[0].open) {
    fail(
      `evidence: ${path}: a fenced block in '${SECTION}' is still open at the end of the section — close it, or use a different fence for a block quoted inside another`,
    );
    return result;
  }
  const body = sections[0].body;
  const headings = body.map((l, i) => [l, i]).filter(([l]) => l.startsWith("### "));
  const first = body.findIndex((l) => l.trim() !== "");
  const firstLine = first === -1 ? "" : body[first];
  if (firstLine === NONE || firstLine.startsWith(`${NONE} `)) {
    const reason =
      firstLine.slice(NONE.length).trim() !== "" ||
      body.slice(first + 1).some((l) => l.trim() !== "");
    if (headings.length > 0) fail(`evidence: ${path}: '${NONE}' and an obligation in one section`);
    else if (!reason) fail(`evidence: ${path}: '${NONE}' needs one sentence saying why`);
    else result.none = true;
    return result;
  }
  if (headings.length === 0) {
    fail(
      `evidence: ${path}: '${SECTION}' holds no obligation — list them or write '${NONE}' with one sentence saying why`,
    );
    return result;
  }
  headings.forEach(([line, at], k) => {
    const m = line.match(HEADING);
    if (!m) {
      fail(
        `evidence: ${path}: heading '${line}' is out of form — use '### O<N> — <claim>', <N> a positive integer without leading zeros`,
      );
      return;
    }
    const id = `O${m[1]}`;
    const end = k + 1 < headings.length ? headings[k + 1][1] : body.length;
    const { parts, unknown, twice } = parseBullets(body.slice(at + 1, end), OBLIGATION_PARTS);
    const errors = [
      ...unknown.map((name) => `evidence: ${id}: unknown part '${name}'`),
      ...twice.map((name) => `evidence: ${id}: part '${name}' written twice`),
    ];
    result.errors.push(...errors);
    result.obligations.push({ id, spec: path, heading: m[2], parts, errors });
  });
  return result;
}

/**
 * The `- **<Part>:** <text>` bullets of `body`, continuation lines (indented two spaces) joined
 * with single spaces. Other lines end a bullet and are ignored. A name outside `known` is
 * listed in `unknown`; a name written a second time in `twice` (the first value is kept).
 */
function parseBullets(body, known) {
  const parts = {};
  const unknown = [];
  const twice = [];
  let current = null;
  for (const line of body) {
    const m = line.match(BULLET);
    if (m) {
      current = null;
      const name = m[1];
      if (!known.includes(name)) unknown.push(name);
      else if (name in parts) twice.push(name);
      else {
        current = name;
        parts[name] = (m[2] ?? "").trim();
      }
      continue;
    }
    if (current !== null && line.startsWith("  ") && line.trim() !== "") {
      parts[current] = `${parts[current]} ${line.trim()}`.trim();
      continue;
    }
    current = null;
  }
  return { parts, unknown, twice };
}

/** `paths` with every path that resolves to an earlier one's file left out (first spelling kept). */
function once(paths) {
  const seen = new Set();
  return paths.filter((p) => {
    let key = resolve(p);
    try {
      key = realpathSync(p);
    } catch {
      // a missing or unreadable path is kept under its resolved spelling; its reader reports it
    }
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * `parseSpec` on every path, paths that resolve to the same file read once under the first
 * spelling, then the check that no id is declared twice. `errors` is every
 * reason; `general` leaves out the ones an obligation carries in its own `errors`.
 */
function readSpecs(paths) {
  const specs = once(paths).map(parseSpec);
  const errors = specs.flatMap((s) => s.errors);
  const general = specs.flatMap((s) => s.general);
  const where = new Map();
  for (const s of specs)
    for (const o of s.obligations) where.set(o.id, [...(where.get(o.id) ?? []), s.path]);
  for (const [id, files] of where)
    if (files.length > 1) {
      const line = `evidence: ${id}: declared more than once (${files.join(", ")})`;
      errors.push(line);
      general.push(line);
    }
  return { specs, ids: [...where.keys()], errors, general };
}

/** The frontmatter fields of a project-memory fact (`metadata.type` nested), or null. */
function frontmatter(text) {
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  if (lines[0] !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end === -1) return null;
  const fields = {};
  let inMetadata = false;
  for (const line of lines.slice(1, end)) {
    if (line === "metadata:") {
      inMetadata = true;
      continue;
    }
    const nested = line.match(/^\s+([a-z]+):\s?(.*)$/);
    if (nested && inMetadata) {
      fields[`metadata.${nested[1]}`] = nested[2].trim();
      continue;
    }
    const top = line.match(/^([a-z]+):\s?(.*)$/);
    if (top) {
      inMetadata = false;
      fields[top[1]] = top[2].trim();
    }
  }
  return { fields, body: lines.slice(end + 1).map((l) => l.replace(/ +$/, "")) };
}

/**
 * The kinds this repository defines: the `### <name>` blocks under `## Evidence kinds` of
 * `kindsFile`, or the `evidence-kind` facts of `kindsDir`. A missing file, heading or
 * directory is no kinds.
 */
function readKinds({ kindsFile, kindsDir }) {
  const kinds = new Map();
  const errors = [];
  const add = (source, name, parts) => {
    if (kinds.has(name)) errors.push(`evidence: ${source}: kind '${name}' defined more than once`);
    else kinds.set(name, parts);
  };
  if (kindsFile !== undefined) {
    const source = kindsFile;
    let lines = [];
    if (existsSync(kindsFile))
      try {
        lines = readLines(kindsFile);
      } catch (e) {
        errors.push(unreadable(kindsFile, e));
      }
    for (const { body } of sectionsOf(lines, KINDS_SECTION)) {
      const headings = body.map((l, i) => [l, i]).filter(([l]) => l.startsWith("### "));
      headings.forEach(([line, at], k) => {
        const name = line.slice(4).trim();
        if (!KEBAB.test(name)) {
          errors.push(`evidence: ${kindsFile}: kind heading '${line}' is not kebab-case`);
          return;
        }
        const end = k + 1 < headings.length ? headings[k + 1][1] : body.length;
        add(source, name, parseBullets(body.slice(at + 1, end), KIND_PARTS).parts);
      });
    }
    return { source, kinds, errors };
  }
  if (kindsDir !== undefined) {
    const source = kindsDir;
    let files = [];
    try {
      files = readdirSync(kindsDir).sort();
    } catch {
      files = [];
    }
    for (const file of files) {
      if (!file.endsWith(".md") || file === "MEMORY.md") continue;
      let text;
      try {
        text = readFileSync(join(kindsDir, file), "utf8");
      } catch {
        continue;
      }
      const fact = frontmatter(text);
      if (!fact || fact.fields["metadata.type"] !== "evidence-kind" || !fact.fields.name) continue;
      add(source, fact.fields.name, parseBullets(fact.body, KIND_PARTS).parts);
    }
    return { source, kinds, errors };
  }
  return { source: NO_SOURCE, kinds, errors };
}

/** One line per part the obligation needs and does not have, in the order of REQUIRED. */
function missingParts(id, parts) {
  return REQUIRED.filter((p) => !parts[p]).map((p) => `evidence: ${id}: missing part '${p}'`);
}

/**
 * Every obligation of `specs` with its kind applied: the obligation's parts over the kind's;
 * Claim and Reference are never taken from a kind.
 */
function resolveAll(specs, opts) {
  const read = readSpecs(specs);
  const { source, kinds, errors: kindErrors } = readKinds(opts);
  // Per obligation the order is: unknown parts, parts written twice, then the missing parts.
  const errors = [...read.general, ...kindErrors];
  const obligations = [];
  for (const o of read.specs.flatMap((s) => s.obligations)) {
    errors.push(...o.errors);
    const kindName = o.parts.Kind || null;
    let parts = { ...o.parts };
    let touches = "";
    if (kindName !== null) {
      const kind = kinds.get(kindName);
      if (!kind) {
        errors.push(`evidence: ${o.id}: kind '${kindName}' is not defined in ${source}`);
        continue;
      }
      for (const name of FROM_KIND) if (!parts[name] && kind[name]) parts[name] = kind[name];
      touches = kind.Touches ?? "";
    }
    errors.push(...missingParts(o.id, parts));
    obligations.push({
      id: o.id,
      spec: o.spec,
      heading: o.heading,
      kind: kindName,
      claim: parts.Claim ?? "",
      reference: parts.Reference ?? "",
      method: parts.Method ?? "",
      passRule: parts["Pass rule"] ?? "",
      artefact: parts.Artefact ?? "",
      tools: parts.Tools ?? "",
      touches,
    });
  }
  return { obligations, ids: read.ids, errors };
}

/**
 * The entries of a `Tools` part, `command: <name>` or `tool: <name>`, comma separated, in the
 * order written without duplicates, and one reason per entry that is neither. A `*` is allowed
 * only as the last character of a `tool:` name, after at least one other; a `command:` name is
 * a bare program name (no `/`, no whitespace, no `*`).
 */
function parseTools(text) {
  const tools = [];
  const errors = [];
  if (text.trim() === "") return { tools, errors };
  for (const raw of text.split(",")) {
    const entry = raw.trim();
    const m = entry.match(/^(command|tool): (\S.*)$/);
    if (!m) {
      errors.push(`'${entry}' is neither 'command: <name>' nor 'tool: <name>'`);
      continue;
    }
    const [, type, name] = m;
    if (type === "tool" && name.includes("*") && !/^[^*]+\*$/.test(name)) {
      errors.push(
        `'${entry}' — '*' is allowed only as the last character, after at least one other`,
      );
      continue;
    }
    if (type === "command" && /[\s/*]/.test(name)) {
      errors.push(`'${entry}' is not a bare program name`);
      continue;
    }
    if (!tools.some((t) => t.type === type && t.name === name)) tools.push({ type, name });
  }
  return { tools, errors };
}

/** Whether a file with an execute bit named `name` is in a directory of `pathEnv`. Runs nothing. */
function onPath(name, pathEnv) {
  for (const dir of (pathEnv ?? "").split(":")) {
    if (dir === "") continue;
    try {
      const st = statSync(join(dir, name));
      if (st.isFile() && (st.mode & 0o111) !== 0) return true;
    } catch {
      // not in this directory
    }
  }
  return false;
}

/** The paths of a `Touches` part, comma separated; an empty part is no path. */
function touchesOf(text) {
  return text.trim() === "" ? [] : text.split(",").map((p) => p.trim());
}

/** Whether `path` names a directory in HEAD of the repository around the current directory. */
function treeInHead(path) {
  const r = spawnSync("git", ["cat-file", "-t", `HEAD:./${path}`], { encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() === "tree";
}

/**
 * The paths that are not one repository-relative file outside `folder`: empty, absolute, `.`,
 * a `.` or `..` segment (or an empty one), a backslash, a directory (on disk under the current
 * directory or in HEAD), the folder itself or a path inside it.
 */
function badTouches(paths, folder) {
  return paths.filter((p) => {
    if (p === "" || p.startsWith("/") || p.includes("\\")) return true;
    if (p.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) return true;
    if (folder !== null && (p === folder || p.startsWith(`${folder}/`))) return true;
    try {
      if (statSync(p).isDirectory()) return true;
    } catch {
      // not on disk
    }
    return treeInHead(p);
  });
}

/**
 * Read `argv` against `spec`: a `single` option is a `--name value` pair (repeatable); a
 * `lists` option takes every argument up to the next one starting `--`; a `flags` option
 * takes no value. Anything else not starting `--` is positional. An unknown option, or a
 * `single` option without a value, throws a UsageError. An empty string is a value.
 */
function readArgs(argv, spec) {
  const out = { single: {}, lists: {}, flags: new Set(), positional: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      out.positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (spec.single.includes(name)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) throw new UsageError();
      (out.single[name] ??= []).push(value);
      i += 1;
    } else if (spec.lists.includes(name)) {
      const values = (out.lists[name] ??= []);
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) values.push(argv[(i += 1)]);
    } else if (spec.flags.includes(name)) {
      out.flags.add(name);
    } else {
      throw new UsageError();
    }
  }
  return out;
}

function list(argv) {
  let args;
  try {
    args = readArgs(argv, { single: ["kinds-file", "kinds-dir"], lists: [], flags: [] });
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, err: [LIST_USAGE] };
    throw e;
  }
  const files = args.single["kinds-file"] ?? [];
  const dirs = args.single["kinds-dir"] ?? [];
  if (args.positional.length === 0 || files.length + dirs.length > 1)
    return { code: 2, err: [LIST_USAGE] };
  const { obligations, errors } = resolveAll(args.positional, {
    kindsFile: files[0],
    kindsDir: dirs[0],
  });
  for (const o of obligations)
    errors.push(
      ...parseTools(o.tools).errors.map((e) => `evidence: ${o.spec}: ${o.id}: Tools: ${e}`),
    );
  if (errors.length > 0) return { code: 2, err: errors };
  if (obligations.length === 0) return { code: 0, out: "none\n" };
  return {
    code: 0,
    out: obligations.map((o) => `${o.id}\t${o.kind ?? "-"}\t${o.heading}\n`).join(""),
  };
}

/** The header block of a plan: its lines before the first line starting `## `. */
function headerBlock(lines) {
  const end = lines.findIndex((l) => l.startsWith("## "));
  return end === -1 ? lines : lines.slice(0, end);
}

/** Every `**Proves:**` line of a plan's header block, trimmed. */
function provesLines(lines) {
  return headerBlock(lines)
    .filter((l) => l.startsWith(PROVES))
    .map((l) => l.trim());
}

/**
 * The ids the `**Proves:**` line of a plan's header block names: `[]` for `none`, `null` when
 * the header block has no readable line.
 */
function readProves(planPath) {
  if (!existsSync(planPath)) return { ids: null, errors: [`evidence: ${planPath}: no such file`] };
  let lines;
  try {
    lines = readLines(planPath);
  } catch (e) {
    return { ids: null, errors: [unreadable(planPath, e)] };
  }
  const found = provesLines(lines);
  if (found.length === 0) return { ids: null, errors: [] };
  if (found.length > 1)
    return {
      ids: null,
      errors: [`evidence: ${planPath}: more than one '${PROVES}' line in its header block`],
    };
  const value = found[0].slice(PROVES.length).trim();
  const ids = provesValue(value);
  if (ids !== null) return { ids, errors: [] };
  return {
    ids: null,
    errors: [
      `evidence: ${planPath}: malformed '${PROVES}' value '${value}' — use 'none' or ids like 'O1, O2'`,
    ],
  };
}

/**
 * The ids a `**Proves:**` value names, `[]` for `none`, null when it is malformed. One trailing
 * period and the spaces around commas are ignored; `none` and ids are case-sensitive.
 */
function provesValue(value) {
  const text = value.endsWith(".") ? value.slice(0, -1).trim() : value;
  if (text === "none") return [];
  const ids = text.split(",").map((id) => id.trim());
  if (!ids.every((id) => /^O[1-9][0-9]*$/.test(id))) return null;
  if (new Set(ids).size !== ids.length) return null;
  return ids;
}

/**
 * The ids a plan proves, the one copy of the rule for a plan without the line: it reads as
 * `none` when `everySpecNone` (the specs declare no obligation and none was refused), and is
 * refused otherwise.
 */
function planProves(planPath, everySpecNone) {
  const { ids, errors } = readProves(planPath);
  if (errors.length > 0 || ids !== null) return { ids: ids ?? [], errors };
  if (everySpecNone) return { ids: [], errors: [] };
  return {
    ids: [],
    errors: [
      `evidence: ${planPath}: no '${PROVES}' line in its header block — add '${PROVES} none' or the ids this slice proves`,
    ],
  };
}

/** Whether each obligation of `specPaths` is proved by exactly one of `planPaths`. */
function check(specPaths, planPaths) {
  const read = readSpecs(specPaths);
  const specOk = read.errors.length === 0;
  const everySpecNone = specOk && read.ids.length === 0;
  const declared = new Set(read.ids);
  const errors = [...read.errors];
  const lines = [];
  const provers = new Map();
  let unread = false;
  for (const planPath of once(planPaths)) {
    // While a spec is refused, a plan without the line is not judged: only its own reading is.
    const proves = specOk ? planProves(planPath, everySpecNone) : readProves(planPath);
    errors.push(...proves.errors);
    if (proves.errors.length > 0) {
      unread = true;
      continue;
    }
    const ids = proves.ids ?? [];
    lines.push(`${planPath}\t${ids.length === 0 ? "none" : ids.join(",")}`);
    if (!specOk) continue;
    for (const id of ids) {
      if (!declared.has(id))
        errors.push(`evidence: ${planPath}: proves ${id}, which no spec declares`);
      else provers.set(id, [...(provers.get(id) ?? []), planPath]);
    }
  }
  if (specOk) {
    const byNumber = [...declared].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    for (const id of byNumber) {
      const plans = provers.get(id) ?? [];
      if (plans.length === 0) {
        // Not judged while a plan's line is unread: that plan may be the one that proves it.
        if (!unread) errors.push(`evidence: ${id}: no plan proves it`);
      } else if (plans.length > 1)
        errors.push(`evidence: ${id}: proved by more than one plan — ${plans.join(", ")}`);
    }
  }
  return { lines, errors };
}

function checkCommand(argv) {
  let args;
  try {
    args = readArgs(argv, { single: [], lists: ["specs", "plans"], flags: [] });
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, err: [CHECK_USAGE] };
    throw e;
  }
  const specs = args.lists.specs ?? [];
  const plans = args.lists.plans ?? [];
  if (args.positional.length > 0 || specs.length === 0 || plans.length === 0)
    return { code: 2, err: [CHECK_USAGE] };
  const { lines, errors } = check(specs, plans);
  if (errors.length > 0) return { code: 2, err: errors };
  return { code: 0, out: lines.map((l) => `${l}\n`).join("") };
}

/**
 * The objective of the given plans: every obligation they prove, kinds resolved, `Tools` parsed,
 * the commands that are not on the PATH and the session tools to look up.
 */
function tools(argv) {
  let args;
  try {
    args = readArgs(argv, {
      single: ["kinds-file", "kinds-dir"],
      lists: ["specs", "plans"],
      flags: [],
    });
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, err: [TOOLS_USAGE] };
    throw e;
  }
  const files = args.single["kinds-file"] ?? [];
  const dirs = args.single["kinds-dir"] ?? [];
  const specs = args.lists.specs ?? [];
  const plans = args.lists.plans ?? [];
  if (args.positional.length > 0 || specs.length === 0 || plans.length === 0)
    return { code: 2, err: [TOOLS_USAGE] };
  if (files.length + dirs.length > 1) return { code: 2, err: [TOOLS_USAGE] };
  const resolved = resolveAll(specs, { kindsFile: files[0], kindsDir: dirs[0] });
  const errors = [...resolved.errors];
  const byId = new Map();
  for (const o of resolved.obligations) {
    const parsed = parseTools(o.tools);
    errors.push(...parsed.errors.map((e) => `evidence: ${o.spec}: ${o.id}: Tools: ${e}`));
    const touches = touchesOf(o.touches);
    for (const bad of badTouches(touches, EVIDENCE_ROOT))
      errors.push(
        `evidence: ${o.spec}: ${o.id}: Touches: '${bad}' must be a repository-relative file outside the evidence folder`,
      );
    byId.set(o.id, { ...o, tools: parsed.tools, touches });
  }
  const everySpecNone = resolved.obligations.length === 0 && resolved.errors.length === 0;
  const declared = new Set(resolved.ids);
  const proven = [];
  for (const planPath of once(plans)) {
    const proves = planProves(planPath, everySpecNone);
    errors.push(...proves.errors);
    for (const id of proves.ids) {
      if (!declared.has(id))
        errors.push(`evidence: ${planPath}: proves ${id}, which no spec declares`);
      else proven.push({ id, plan: planPath });
    }
  }
  if (errors.length > 0) return { code: 2, err: errors };
  const obligations = proven
    .filter(({ id }) => byId.has(id))
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(({ id, plan }) => {
      const o = byId.get(id);
      return {
        id,
        spec: o.spec,
        plan,
        heading: o.heading,
        kind: o.kind,
        claim: o.claim,
        reference: o.reference,
        method: o.method,
        passRule: o.passRule,
        artefact: o.artefact,
        tools: o.tools,
        touches: o.touches,
      };
    });
  const sorted = (xs) => [...new Set(xs)].sort();
  const all = obligations.flatMap((o) => o.tools);
  const out = {
    obligations,
    missingCommands: sorted(
      all
        .filter((t) => t.type === "command" && !onPath(t.name, process.env.PATH))
        .map((t) => t.name),
    ),
    sessionTools: sorted(all.filter((t) => t.type === "tool").map((t) => t.name)),
  };
  return { code: 0, out: `${JSON.stringify(out)}\n` };
}

/** A value set in a Markdown table cell as inert text: one line, no link, no image, no tag. */
function escapeCell(text) {
  return String(text)
    .replace(/[\\|[\]]/g, (c) => `\\${c}`)
    .replace(/</g, "&lt;")
    .replace(/:/g, "&#58;") // a bare scheme (https://, mailto:) is not autolinked
    .replace(/@/g, "&#64;") // nor an address
    .replace(/(www)\./gi, "$1&#46;") // nor a www. name
    .replace(/\r\n|\r|\n/g, " ");
}

/** The link to `path`, a file of the results' evidence folder, at the commit `prefix` names. */
function artefactUrl(prefix, results, path) {
  const folder = `${EVIDENCE_ROOT}/${results.feature}/slice-${results.slice}/`;
  return `${prefix}${folder}${path
    .split("/")
    .map((p) =>
      encodeURIComponent(p).replace(
        /[()]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join("/")}`;
}

/** Whether a text would open or close the evidence block, or start a heading, in a PR body. */
const unsafeText = (text) =>
  text.includes(OPEN_MARK) || text.includes(CLOSE_MARK) || /(^|[\r\n])[ \t]*#/.test(text);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Read and validate a `results.json`: `{ results }` when it is whole, else one
 * `evidence: <file>: <where>: <reason>` line per reason.
 */
function loadResults(path) {
  if (!existsSync(path)) return { errors: [`evidence: ${path}: no such file`] };
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    if (e instanceof SyntaxError) return { errors: [`evidence: ${path}: not valid JSON`] };
    return { errors: [unreadable(path, e)] };
  }
  return validateResults(data, path);
}

/** `loadResults`' checks on parsed `data`; `path` names it in the lines. */
function validateResults(data, path) {
  const errors = [];
  const fail = (where, reason) => errors.push(`evidence: ${path}: ${where}: ${reason}`);
  if (!isObject(data)) return { errors: [`evidence: ${path}: not a results object`] };
  const keys = (obj, allowed, where) => {
    for (const k of Object.keys(obj))
      if (!allowed.includes(k)) fail(where === "" ? k : `${where}.${k}`, "unknown key");
  };
  const text = (value, where, { empty = true } = {}) => {
    if (typeof value !== "string") {
      fail(where, "must be a string");
      return;
    }
    if (!empty && value === "") fail(where, "must not be empty");
    else if (unsafeText(value)) fail(where, "holds an evidence marker or a line starting with '#'");
  };
  keys(data, ["version", "feature", "slice", "repair", "notes", "obligations"], "");
  if (data.version !== 1) fail("version", "must be 1");
  if (typeof data.feature !== "string" || !KEBAB.test(data.feature))
    fail("feature", "must be kebab-case");
  if (!Number.isInteger(data.slice) || data.slice < 1) fail("slice", "must be a positive integer");
  if (typeof data.repair !== "boolean") fail("repair", "must be true or false");
  if (!Array.isArray(data.notes) || !data.notes.every((n) => typeof n === "string"))
    fail("notes", "must be an array of strings");
  else
    data.notes.forEach((n, i) => {
      if (!n.startsWith(NOTE_PREFIX)) fail(`notes[${i}]`, `must start with '${NOTE_PREFIX}'`);
      else if (/[\r\n]/.test(n)) fail(`notes[${i}]`, "must be one line");
      else text(n, `notes[${i}]`);
    });
  if (!Array.isArray(data.obligations)) fail("obligations", "must be an array");
  else {
    const seen = new Set();
    data.obligations.forEach((o, i) => {
      let at = `obligations[${i}]`;
      if (!isObject(o)) {
        fail(at, "must be an object");
        return;
      }
      if (typeof o.id !== "string" || !/^O[1-9][0-9]*$/.test(o.id))
        fail(`${at}.id`, "must be O<N>, <N> a positive integer without leading zeros");
      else if (seen.has(o.id)) fail(`${at}.id`, `repeats '${o.id}'`);
      else {
        seen.add(o.id);
        at = o.id;
      }
      keys(o, ["id", "heading", "artefacts", "rows"], at);
      text(o.heading, `${at}: heading`, { empty: false });
      if (!Array.isArray(o.artefacts)) fail(`${at}: artefacts`, "must be an array");
      else
        o.artefacts.forEach((a, k) => {
          const w = `${at}: artefacts[${k}]`;
          if (!isObject(a)) return fail(w, "must be an object");
          keys(a, ["path", "caption"], w);
          if (
            typeof a.path !== "string" ||
            a.path === "" ||
            a.path.startsWith("/") ||
            a.path.includes("\\") ||
            a.path.split("/").includes("..")
          )
            fail(`${w}.path`, "must be a relative path inside the evidence folder");
          text(a.caption, `${w}.caption`, { empty: false });
        });
      if (!Array.isArray(o.rows)) fail(`${at}: rows`, "must be an array");
      else {
        const labels = new Set();
        o.rows.forEach((r, k) => {
          const w = `${at}: rows[${k}]`;
          if (!isObject(r)) return fail(w, "must be an object");
          keys(r, ["label", "expected", "measured", "status", "reason"], w);
          text(r.label, `${w}.label`, { empty: false });
          if (typeof r.label === "string" && r.label !== "") {
            if (labels.has(r.label)) fail(`${w}.label`, `repeats '${r.label}'`);
            labels.add(r.label);
          }
          text(r.expected, `${w}.expected`);
          text(r.measured, `${w}.measured`);
          if (!STATUSES.includes(r.status))
            fail(`${w}.status`, "must be pass, fail or not-measured");
          text(r.reason, `${w}.reason`);
        });
      }
    });
  }
  return errors.length > 0 ? { errors } : { results: data, errors };
}

/** A frozen objective (the tools check's JSON): `{ objective }`, or the lines refusing it. */
function loadObjective(objectivePath) {
  if (!existsSync(objectivePath)) return { errors: [`evidence: ${objectivePath}: no such file`] };
  let objective;
  try {
    objective = JSON.parse(readFileSync(objectivePath, "utf8"));
  } catch {
    return { errors: [`evidence: ${objectivePath}: not valid JSON`] };
  }
  if (!isObject(objective) || !Array.isArray(objective.obligations))
    return {
      errors: [`evidence: ${objectivePath}: not an objective — no 'obligations' array`],
    };
  return { objective, errors: [] };
}

/** What only the orchestrator writes, and the obligations, checked against a frozen objective. */
function checkObjective(path, results, objectivePath) {
  const { objective, errors: bad } = loadObjective(objectivePath);
  if (bad.length > 0) return bad;
  const errors = [];
  const fail = (where, reason) => errors.push(`evidence: ${path}: ${where}: ${reason}`);
  const wanted = objective.obligations.map((o) => o.id);
  const got = results.obligations.map((o) => o.id);
  for (const id of wanted) if (!got.includes(id)) fail(id, "in the objective, not in the results");
  for (const o of results.obligations) {
    if (!wanted.includes(o.id)) fail(o.id, "not in the objective");
    else if (objective.obligations.find((w) => w.id === o.id).heading !== o.heading)
      fail(`${o.id}: heading`, "differs from the objective's");
    if (o.rows.length === 0) fail(o.id, "no rows");
    o.rows.forEach((r, k) => {
      if (r.reason !== "") fail(`${o.id}: rows[${k}].reason`, "only the orchestrator writes this");
    });
  }
  if (results.repair) fail("repair", "only the orchestrator writes this");
  if (results.notes.length > 0) fail("notes", "only the orchestrator writes this");
  return errors;
}

/** The `## Evidence` block of a PR body, markers included, rendered from `results`. */
function evidenceBlock(results, prefix) {
  const out = [OPEN_MARK, "## Evidence", ""];
  const url = (p) => artefactUrl(prefix, results, p);
  const table = (rows) => [
    "| | Expected | Measured | |",
    "|---|---|---|---|",
    ...rows.map(
      (r) =>
        `| ${escapeCell(r.label)} | ${escapeCell(r.expected)} | ${escapeCell(r.measured)} | ${MARKS[r.status]} |`,
    ),
  ];
  for (const o of results.obligations) {
    const heading = `### ${o.id} — ${escapeCell(o.heading)}`;
    if (o.rows.length === 0) {
      out.push(`${heading} · not measured — the evidence run produced nothing usable`, "");
      continue;
    }
    const passing = o.rows.filter((r) => r.status === "pass").length;
    out.push(`${heading} · ${passing} of ${o.rows.length} rows pass`, "");
    const images = o.artefacts.filter((a) => IMAGE.test(a.path));
    const others = o.artefacts.filter((a) => !IMAGE.test(a.path));
    if (images.length > 0) {
      const cell = (a) => {
        const c = escapeCell(a.caption);
        return `[![${c}](${url(a.path)})](${url(a.path)})`;
      };
      out.push(
        `| ${images.map((a) => escapeCell(a.caption)).join(" | ")} |`,
        `|${images.map(() => "---|").join("")}`,
        `| ${images.map(cell).join(" | ")} |`,
        "",
      );
    }
    if (others.length > 0)
      out.push(...others.map((a) => `- [${escapeCell(a.caption)}](${url(a.path)})`), "");
    if (o.rows.length <= MAX_ROWS) out.push(...table(o.rows), "");
    else {
      const shown = o.rows.filter((r) => r.status !== "pass");
      if (shown.length > 0) out.push(...table(shown), "");
      out.push(`All ${o.rows.length} rows: [results.json](${url("results.json")})`, "");
    }
  }
  if (results.repair) out.push("One repair pass ran after review.");
  out.push(CLOSE_MARK);
  return `${out.join("\n")}\n`;
}

/** The `## Needs you` line of one failing or unmeasured row. */
function needsYouLine(id, row) {
  const label = escapeCell(row.label);
  if (row.status === "not-measured")
    return `- ${id} · ${label}: not measured — ${escapeCell(row.measured)}`;
  const reason = row.reason === "" ? "no reason given after one repair" : escapeCell(row.reason);
  return `- ${id} · ${label}: expected ${escapeCell(row.expected)}, measured ${escapeCell(row.measured)} — ${reason}`;
}

/** Every `## Needs you` line of `results`: five rows per obligation at most, then the notes. */
function needsYouLines(results) {
  const lines = [];
  for (const o of results.obligations) {
    const open = o.rows.filter((r) => r.status !== "pass");
    lines.push(...open.slice(0, 5).map((r) => needsYouLine(o.id, r)));
    if (open.length > 5) lines.push(`- ${o.id} · and ${open.length - 5} more — see Evidence`);
  }
  return [
    ...lines,
    ...results.notes.map((n) => `${NOTE_PREFIX}${escapeCell(n.slice(NOTE_PREFIX.length))}`),
  ];
}

function render(argv) {
  let args;
  try {
    args = readArgs(argv, {
      single: ["results", "link-prefix", "objective", "feature", "slice"],
      lists: [],
      flags: ["needs-you"],
    });
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, err: [RENDER_USAGE] };
    throw e;
  }
  const one = (name) => args.single[name] ?? [];
  const bad = ["results", "link-prefix", "objective", "feature", "slice"].some(
    (n) => one(n).length > 1,
  );
  if (
    bad ||
    args.positional.length > 0 ||
    one("results").length === 0 ||
    one("link-prefix").length === 0 ||
    one("feature").length !== one("slice").length
  )
    return { code: 2, err: [RENDER_USAGE] };
  const path = one("results")[0];
  const prefix = one("link-prefix")[0];
  const errors = [];
  if (!prefix.endsWith("/")) errors.push("evidence: --link-prefix: must end with '/'");
  const { results, errors: loadErrors } = loadResults(path);
  errors.push(...loadErrors);
  if (results) {
    if (one("objective").length === 1)
      errors.push(...checkObjective(path, results, one("objective")[0]));
    if (one("feature").length === 1) {
      const feature = one("feature")[0];
      const slice = one("slice")[0];
      if (results.feature !== feature)
        errors.push(
          `evidence: ${path}: feature: is '${results.feature}', the slice being measured is '${feature}'`,
        );
      if (String(results.slice) !== slice)
        errors.push(
          `evidence: ${path}: slice: is ${results.slice}, the slice being measured is ${slice}`,
        );
    }
  }
  if (errors.length > 0) return { code: 2, err: errors };
  if (args.flags.has("needs-you")) {
    const lines = needsYouLines(results);
    return { code: 0, out: lines.map((l) => `${l}\n`).join("") };
  }
  return { code: 0, out: evidenceBlock(results, prefix) };
}

/**
 * `summary`: the umbrella PR's `## Evidence` block from the slices' results — one table row per
 * obligation, ordered by id number, then every failing or unmeasured row of every obligation.
 */
function summary(argv) {
  let args;
  try {
    args = readArgs(argv, { single: ["results", "pr"], lists: ["specs"], flags: [] });
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, err: [SUMMARY_USAGE] };
    throw e;
  }
  if (args.positional.length > 0) return { code: 2, err: [SUMMARY_USAGE] };
  const paths = args.single.results ?? [];
  if (paths.length === 0) return { code: 2, err: ["evidence: summary: no results given"] };
  const errors = [];
  const refs = new Map();
  for (const value of args.single.pr ?? []) {
    const m = value.match(/^([1-9][0-9]*)=([#!][1-9][0-9]*)$/);
    if (!m)
      errors.push(`evidence: --pr ${value}: expected <slice>=<ref> with a ref like #12 or !12`);
    else refs.set(Number(m[1]), m[2]);
  }
  const slices = new Set();
  const owner = new Map(); // obligation id → { slice, obligation }
  for (const path of paths) {
    const { results, errors: loadErrors } = loadResults(path);
    errors.push(...loadErrors);
    if (!results) continue;
    if (slices.has(results.slice)) {
      errors.push(`evidence: ${path}: slice ${results.slice} given twice`);
      continue;
    }
    slices.add(results.slice);
    for (const o of results.obligations) {
      const prior = owner.get(o.id);
      if (prior)
        errors.push(`evidence: ${path}: ${o.id} is already reported by slice ${prior.slice}`);
      else owner.set(o.id, { slice: results.slice, obligation: o });
    }
  }
  const specPaths = args.lists.specs ?? [];
  const declared = [];
  if (specPaths.length > 0) {
    const read = readSpecs(specPaths);
    errors.push(...read.general);
    for (const o of read.specs.flatMap((s) => s.obligations))
      if (!owner.has(o.id)) declared.push(o);
  }
  if (errors.length > 0) return { code: 2, err: errors };
  const ordered = [
    ...owner.values(),
    ...declared.map((o) => ({ slice: null, obligation: { id: o.id, heading: o.heading } })),
  ].sort((a, b) => Number(a.obligation.id.slice(1)) - Number(b.obligation.id.slice(1)));
  const out = [
    OPEN_MARK,
    "## Evidence",
    "",
    "| Obligation | Proved in | Rows passing |",
    "|---|---|---|",
  ];
  const open = [];
  for (const { slice, obligation: o } of ordered) {
    if (slice === null) {
      out.push(`| ${o.id} — ${escapeCell(o.heading)} | — | not proved |`);
      continue;
    }
    const where = refs.get(slice) ?? `slice ${slice}`;
    const passing =
      o.rows.length === 0
        ? "not measured"
        : `${o.rows.filter((r) => r.status === "pass").length} of ${o.rows.length}`;
    out.push(`| ${o.id} — ${escapeCell(o.heading)} | ${where} | ${passing} |`);
    for (const r of o.rows) if (r.status !== "pass") open.push(needsYouLine(o.id, r));
  }
  if (open.length > 0) out.push("", ...open.slice(0, SUMMARY_CAP));
  if (open.length > SUMMARY_CAP)
    out.push(`… and ${open.length - SUMMARY_CAP} more — see the slice PRs`);
  out.push(CLOSE_MARK);
  return { code: 0, out: `${out.join("\n")}\n` };
}

/** A line without its one trailing `\r`. */
const bare = (line) => line.replace(/\r$/, "");

/** The non-blank lines of a text, each without its trailing `\r`. */
const nonBlank = (text) =>
  text
    .split("\n")
    .map(bare)
    .filter((l) => l.trim() !== "");

/**
 * `splice`: a PR body with the text between the evidence markers replaced by a block (inserted
 * above the fold when the body has none) and, with --needs-you, the evidence lines of its
 * `## Needs you` section replaced. Every other byte of the body is kept.
 */
function splice(argv) {
  let args;
  try {
    args = readArgs(argv, {
      single: ["body", "block", "needs-you", "old-needs-you"],
      lists: [],
      flags: [],
    });
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, err: [SPLICE_USAGE] };
    throw e;
  }
  const one = (name) => args.single[name] ?? [];
  if (
    args.positional.length > 0 ||
    ["body", "block", "needs-you", "old-needs-you"].some((n) => one(n).length > 1) ||
    one("body").length === 0 ||
    one("block").length === 0
  )
    return { code: 2, err: [SPLICE_USAGE] };
  const errors = [];
  const paired = one("needs-you").length === one("old-needs-you").length;
  if (!paired) errors.push("evidence: splice: --needs-you and --old-needs-you go together");
  const texts = {};
  for (const name of ["body", "block", "needs-you", "old-needs-you"]) {
    const path = one(name)[0];
    if (path === undefined) continue;
    if (!existsSync(path)) {
      errors.push(`evidence: ${path}: no such file`);
      continue;
    }
    try {
      texts[name] = readFileSync(path, "utf8");
    } catch (e) {
      errors.push(unreadable(path, e));
    }
  }
  const bodyPath = one("body")[0];
  const blockPath = one("block")[0];
  let block;
  if (texts.block !== undefined) {
    block = texts.block.split("\n").map(bare);
    if (block[block.length - 1] === "") block.pop();
    if (block.length < 2 || block[0] !== OPEN_MARK || block[block.length - 1] !== CLOSE_MARK) {
      errors.push(`evidence: ${blockPath}: not an evidence block`);
      block = undefined;
    }
  }
  const marks = (lines) => ({
    open: lines.flatMap((l, i) => (bare(l) === OPEN_MARK ? [i] : [])),
    close: lines.flatMap((l, i) => (bare(l) === CLOSE_MARK ? [i] : [])),
  });
  let lines;
  let trailing = false;
  let cr = "";
  if (texts.body !== undefined) {
    const nl = texts.body.indexOf("\n");
    cr = nl > 0 && texts.body[nl - 1] === "\r" ? "\r" : "";
    lines = texts.body.split("\n");
    if (lines[lines.length - 1] === "") {
      lines.pop();
      trailing = true;
    }
    const { open, close } = marks(lines);
    const balanced =
      (open.length === 0 && close.length === 0) ||
      (open.length === 1 && close.length === 1 && open[0] < close[0]);
    if (!balanced) errors.push(`evidence: ${bodyPath}: evidence markers are unbalanced`);
  }
  if (errors.length > 0) return { code: 2, err: errors };

  const isBlank = (i) => i >= 0 && i < lines.length && bare(lines[i]).trim() === "";
  const written = (text) => `${text}${cr}`;
  /** Insert `added` before index `at`, a blank line between it and each non-blank neighbour. */
  const insertAt = (at, added) => {
    const before = at > 0 && !isBlank(at - 1) ? [written("")] : [];
    const after = at < lines.length && !isBlank(at) ? [written("")] : [];
    if (at === lines.length && !trailing && lines.length > 0) {
      lines[lines.length - 1] = written(lines[lines.length - 1]);
      trailing = true;
    }
    lines.splice(at, 0, ...before, ...added.map(written), ...after);
  };

  if (one("needs-you").length === 1) {
    const fresh = nonBlank(texts["needs-you"]);
    const old = new Set(nonBlank(texts["old-needs-you"]));
    const details = lines.findIndex((l) => bare(l) === "<details>");
    const limit = details === -1 ? lines.length : details;
    const { open, close } = marks(lines);
    const inside = (i) => open.length === 1 && i >= open[0] && i <= close[0];
    const ends = (l) =>
      bare(l).startsWith("## ") || bare(l) === OPEN_MARK || bare(l) === "<details>";
    const sectionEnd = (from) => {
      let k = from + 1;
      while (k < limit && !ends(lines[k])) k += 1;
      return k;
    };
    let heading = -1;
    for (let i = 0; i < limit; i += 1)
      if (!inside(i) && bare(lines[i]) === "## Needs you") {
        heading = i;
        break;
      }
    if (heading !== -1) {
      const end = sectionEnd(heading);
      const kept = lines.slice(heading + 1, end).filter((l) => {
        const t = bare(l);
        return !(/^- O[1-9][0-9]* · /.test(t) || t.startsWith(NOTE_PREFIX) || old.has(t));
      });
      let last = -1;
      kept.forEach((l, k) => {
        if (bare(l).trim() !== "") last = k;
      });
      if (last === -1 && fresh.length === 0) {
        lines.splice(heading, end - heading);
        if (heading > 0 && !isBlank(heading - 1) && heading < lines.length)
          lines.splice(heading, 0, written(""));
      } else {
        if (last === -1) {
          // Only blank lines are left: the new lines go after one blank line under the heading.
          kept.splice(0, kept.length, written(""), written(""));
          last = 0;
        }
        kept.splice(last + 1, 0, ...fresh.map(written));
        lines.splice(heading + 1, end - heading - 1, ...kept);
      }
    } else if (fresh.length > 0) {
      let why = -1;
      for (let i = 0; i < limit; i += 1)
        if (!inside(i) && bare(lines[i]) === "## Why") {
          why = i;
          break;
        }
      if (why === -1)
        return {
          code: 2,
          err: [`evidence: ${bodyPath}: no '## Why' section to place '## Needs you' after`],
        };
      const at = sectionEnd(why);
      const section = ["## Needs you", "", ...fresh];
      insertAt(at, section);
    }
  }

  const { open, close } = marks(lines);
  if (open.length === 1) lines.splice(open[0], close[0] - open[0] + 1, ...block.map(written));
  else {
    const details = lines.findIndex((l) => bare(l) === "<details>");
    insertAt(details === -1 ? lines.length : details, block);
  }
  return { code: 0, out: lines.join("\n") + (trailing ? "\n" : "") };
}

/**
 * The results of a run that was not usable twice, rebuilt from the objective: every obligation
 * of the objective in its order, with its heading; one the file holds whole, with at least one
 * row, keeps its artefacts and rows, every reason cleared; any other is written without rows.
 * `feature`, `slice`, `repair` and `notes` are the orchestrator's — the file's are dropped — and
 * the one note names the obligations written without rows.
 */
function salvage(argv) {
  let args;
  try {
    args = readArgs(argv, {
      single: ["results", "objective", "feature", "slice"],
      lists: [],
      flags: [],
    });
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, err: [SALVAGE_USAGE] };
    throw e;
  }
  const one = (name) => args.single[name] ?? [];
  if (
    args.positional.length > 0 ||
    ["results", "objective", "feature", "slice"].some((n) => one(n).length !== 1)
  )
    return { code: 2, err: [SALVAGE_USAGE] };
  const path = one("results")[0];
  const feature = one("feature")[0];
  const slice = Number(one("slice")[0]);
  const errors = [];
  if (!KEBAB.test(feature)) errors.push("evidence: --feature: must be kebab-case");
  if (!/^[1-9][0-9]*$/.test(one("slice")[0]))
    errors.push("evidence: --slice: must be a positive integer");
  const { objective, errors: bad } = loadObjective(one("objective")[0]);
  errors.push(...bad);
  if (errors.length > 0) return { code: 2, err: errors };
  let data = null;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    data = null; // missing, unreadable or not JSON: nothing in it is whole
  }
  const found = isObject(data) && Array.isArray(data.obligations) ? data.obligations : [];
  const unmeasured = [];
  const obligations = objective.obligations.map(({ id, heading }) => {
    const same = found.filter((o) => isObject(o) && o.id === id);
    if (same.length === 1 && Array.isArray(same[0].rows) && same[0].rows.length > 0) {
      const o = {
        ...same[0],
        heading,
        rows: same[0].rows.map((r) => (isObject(r) ? { ...r, reason: "" } : r)),
      };
      const whole = { version: 1, feature, slice, repair: false, notes: [], obligations: [o] };
      if (validateResults(whole, path).errors.length === 0) return o;
    }
    unmeasured.push(id);
    return { id, heading, artefacts: [], rows: [] };
  });
  const notes =
    unmeasured.length > 0
      ? [
          `${NOTE_PREFIX}the run produced nothing usable for ${unmeasured.join(", ")}, twice — shown as not measured.`,
        ]
      : [];
  const out = { version: 1, feature, slice, repair: false, notes, obligations };
  return { code: 0, out: `${JSON.stringify(out, null, 2)}\n` };
}

/**
 * The values of an env file: `[export ]KEY=VALUE` lines, `#` and blank lines skipped,
 * whitespace around key and value and one pair of quotes around the value removed.
 */
function envValues(text) {
  const values = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0])
      value = value.slice(1, -1);
    values.push({ key: m[1], value });
  }
  return values;
}

/** Every file and symbolic link under `dir`, sorted, links never followed. */
function walk(dir) {
  const found = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    const st = lstatSync(path);
    if (st.isSymbolicLink()) found.push({ path, link: true });
    else if (st.isDirectory()) found.push(...walk(path));
    else if (st.isFile()) found.push({ path, link: false });
  }
  return found;
}

/** Refuse an evidence folder that holds a symlink, or a text file with a value of an env file. */
function scan(argv) {
  let args;
  try {
    args = readArgs(argv, { single: ["folder", "env-file"], lists: [], flags: [] });
  } catch (e) {
    if (e instanceof UsageError) return { code: 2, err: [SCAN_USAGE] };
    throw e;
  }
  const folders = args.single.folder ?? [];
  const envFiles = args.single["env-file"] ?? [];
  if (
    args.positional.length > 0 ||
    folders.length !== 1 ||
    !existsSync(folders[0]) ||
    !envFiles.every((f) => existsSync(f))
  )
    return { code: 2, err: [SCAN_USAGE] };
  const secrets = envFiles.flatMap((file) =>
    envValues(readFileSync(file, "utf8"))
      .filter(({ value }) => value.length > 8)
      .map(({ key, value }) => ({ key, value, file })),
  );
  const errors = [];
  const top = lstatSync(folders[0]);
  const entries = top.isSymbolicLink()
    ? [{ path: folders[0], link: true }]
    : top.isDirectory()
      ? walk(folders[0])
      : [{ path: folders[0], link: false }];
  for (const { path, link } of entries) {
    if (link) {
      errors.push(`evidence: ${path}: symlink`);
      continue;
    }
    const bytes = readFileSync(path);
    if (bytes.subarray(0, 8000).includes(0)) continue;
    const text = bytes.toString("utf8");
    for (const { key, value, file } of secrets)
      if (text.includes(value))
        errors.push(`evidence: ${path}: holds the value of ${key} from ${file}`);
  }
  if (errors.length > 0) return { code: 2, err: errors };
  return { code: 0, out: "" };
}

/** `git` with an argument list, never through a shell; its stdout, trimmed. Throws on failure. */
function git(args, opts = {}) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  }).trim();
}

/** `git` that does not throw: `{ ok, out }`. */
function gitTry(args) {
  const r = spawnSync("git", args, { encoding: "utf8" });
  return { ok: r.status === 0, out: r.stdout ?? "" };
}

/** The full id of the commit `value` names, or null. */
function commitOf(value) {
  const r = gitTry(["rev-parse", "--verify", "--quiet", `${value}^{commit}`]);
  return r.ok ? r.out.trim() : null;
}

/** A path as git names it relative to the current directory, `./`-prefixed. */
const atPath = (path) => `./${relative(process.cwd(), resolve(path))}`;

/** The path's content at `commit` (`null` when the commit does not hold it). */
function showAt(commit, path) {
  const r = spawnSync("git", ["show", `${commit}:${atPath(path)}`], { encoding: "utf8" });
  return r.status === 0 ? r.stdout : null;
}

/** The raw lines of every section headed `heading` (found fence-aware, compared unblanked). */
function rawSections(lines, heading) {
  return sectionsOf(lines, heading).map(({ start, body }) =>
    lines.slice(start, start + 1 + body.length),
  );
}

/** Parse a guard check's arguments, or null on a usage error. */
function guardArgs(argv, spec) {
  try {
    return readArgs(argv, spec);
  } catch (e) {
    if (e instanceof UsageError) return null;
    throw e;
  }
}

/** The objective's text — specs' sections, kinds, Proves lines — the same at two commits. */
function guardObjective(argv) {
  const args = guardArgs(argv, {
    single: ["base", "head", "kinds-file"],
    lists: ["specs", "plans"],
    flags: [],
  });
  const one = (n) => args?.single[n] ?? [];
  if (
    args === null ||
    args.positional.length > 0 ||
    one("base").length !== 1 ||
    one("head").length !== 1 ||
    one("kinds-file").length > 1 ||
    (args.lists.specs ?? []).length === 0 ||
    (args.lists.plans ?? []).length === 0
  )
    return { code: 2, err: [OBJECTIVE_USAGE] };
  const errors = [];
  const base = commitOf(one("base")[0]);
  const head = commitOf(one("head")[0]);
  if (base === null) errors.push(`evidence: ${one("base")[0]}: not a commit`);
  if (head === null) errors.push(`evidence: ${one("head")[0]}: not a commit`);
  if (errors.length > 0) return { code: 2, err: errors };
  const compare = (paths, read, what) => {
    for (const path of paths) {
      const before = showAt(base, path);
      const after = showAt(head, path);
      if (before === null && after === null) {
        errors.push(`evidence: ${path}: no such file at either commit`);
        continue;
      }
      const a = JSON.stringify(read(linesOf(before ?? "")));
      const b = JSON.stringify(read(linesOf(after ?? "")));
      if (a !== b) errors.push(`evidence: ${path}: ${what} differs between the two commits`);
    }
  };
  compare(args.lists.specs, (l) => rawSections(l, SECTION), `the '${SECTION}' section`);
  compare(
    one("kinds-file"),
    (l) => rawSections(l, KINDS_SECTION),
    `the '${KINDS_SECTION}' section`,
  );
  compare(args.lists.plans, provesLines, `the '${PROVES}' line`);
  if (errors.length > 0) return { code: 2, err: errors };
  return { code: 0, out: "" };
}

/** Every commit of the range that touches the folder is one the orchestrator recorded. */
function guardCommits(argv) {
  const args = guardArgs(argv, {
    single: ["base", "head", "folder", "recorded"],
    lists: [],
    flags: [],
  });
  const one = (n) => args?.single[n] ?? [];
  if (
    args === null ||
    args.positional.length > 0 ||
    one("base").length !== 1 ||
    one("head").length !== 1 ||
    one("folder").length !== 1
  )
    return { code: 2, err: [COMMITS_USAGE] };
  const errors = [];
  const base = commitOf(one("base")[0]);
  const head = commitOf(one("head")[0]);
  if (base === null) errors.push(`evidence: ${one("base")[0]}: not a commit`);
  if (head === null) errors.push(`evidence: ${one("head")[0]}: not a commit`);
  if (errors.length > 0) return { code: 2, err: errors };
  const folder = one("folder")[0];
  const recorded = new Set(one("recorded"));
  const touched = git([
    "--literal-pathspecs",
    "log",
    "--format=%H",
    `${base}..${head}`,
    "--",
    folder,
  ])
    .split("\n")
    .filter((c) => c !== "");
  for (const c of touched)
    if (!recorded.has(c))
      errors.push(`evidence: ${c}: touches ${folder} and is not a recorded evidence commit`);
  if (errors.length > 0) return { code: 2, err: errors };
  return { code: 0, out: "" };
}

/** NUL-separated git output as a list. */
const zList = (out) => out.split("\0").filter((p) => p !== "");

/** Whether `path` lies in `folder` or is it (a literal prefix, never a pathspec). */
const inFolder = (path, folder) =>
  folder !== null && (path === folder || path.startsWith(`${folder}/`));

/**
 * Restore the `--touches` paths HEAD tracks, after checking every one of them: one refusal
 * restores nothing. A path HEAD does not track is skipped.
 */
function restoreTouches(paths, folder) {
  const bad = badTouches(paths, folder);
  if (bad.length > 0)
    return bad.map(
      (p) =>
        `evidence: --touches ${p}: must be a repository-relative file outside the evidence folder`,
    );
  for (const p of paths)
    if (gitTry(["cat-file", "-e", `HEAD:./${p}`]).ok)
      git(["--literal-pathspecs", "checkout", "-q", "HEAD", "--", p]);
  return [];
}

/** The content hash of a file, or null when there is none. */
function hashOf(path) {
  let st;
  try {
    st = lstatSync(path); // not existsSync: it follows a link, so a dangling one would read as absent
  } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return null;
    throw e;
  }
  if (st.isSymbolicLink()) return `link:${readlinkSync(path)}`;
  return git(["hash-object", "--", path]);
}

/** The content hash of every file under the repository's hooks directory, keyed by path. */
function hooksOf() {
  const dir = git(["rev-parse", "--git-path", "hooks"]);
  const hooks = {};
  if (!existsSync(dir)) return hooks;
  const visit = (d) => {
    for (const name of readdirSync(d).sort()) {
      const path = join(d, name);
      const st = lstatSync(path);
      if (st.isDirectory()) visit(path);
      else hooks[path] = hashOf(path);
    }
  };
  visit(dir);
  return hooks;
}

/**
 * A hash of the repository's own git config (`--local`, and `--worktree`, which reads as
 * `--local` where per-worktree config is off): a setting such as core.fsmonitor or
 * core.sshCommand runs a program on later git commands.
 */
function configOf() {
  const list = (scope) => gitTry(["config", scope, "--list", "-z"]).out;
  return createHash("sha256")
    .update(`${list("--local")}\0\0${list("--worktree")}`)
    .digest("hex");
}

/** Tracked files that differ from `commit` in the working tree, outside `folder`. */
function trackedChanges(commit, folder) {
  return zList(git(["diff", "-z", "--name-only", commit])).filter((p) => !inFolder(p, folder));
}

/** Untracked, non-ignored files, sorted. */
const untrackedFiles = () =>
  zList(git(["ls-files", "-z", "--others", "--exclude-standard"])).sort();

/** Move to the top of the repository: every path the guard reads is repository-relative. */
function toTop() {
  process.chdir(git(["rev-parse", "--show-toplevel"]));
}

/** Restore the declared paths, require committed code outside the folder, record the state. */
function guardSnapshot(argv) {
  const args = guardArgs(argv, { single: ["out", "folder", "touches"], lists: [], flags: [] });
  const one = (n) => args?.single[n] ?? [];
  if (
    args === null ||
    args.positional.length > 0 ||
    one("out").length !== 1 ||
    one("folder").length > 1
  )
    return { code: 2, err: [SNAPSHOT_USAGE] };
  const out = resolve(one("out")[0]);
  const folder = one("folder").length === 1 ? one("folder")[0].replace(/\/+$/, "") : null;
  toTop();
  const refused = restoreTouches(one("touches"), folder);
  if (refused.length > 0) return { code: 2, err: refused };
  if (folder !== null) {
    const changed = trackedChanges("HEAD", folder);
    if (changed.length > 0)
      return {
        code: 2,
        err: changed.map((p) => `evidence: ${p}: uncommitted change before the evidence run`),
      };
  }
  const branch = gitTry(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const state = {
    head: git(["rev-parse", "HEAD"]),
    branch: branch.ok ? branch.out.trim() : "",
    settings: hashOf(SETTINGS),
    hooks: hooksOf(),
    config: configOf(),
    untracked: untrackedFiles(),
  };
  writeFileSync(out, `${JSON.stringify(state)}\n`);
  return { code: 0, out: "" };
}

/** Restore the declared paths, then compare the tree with the snapshot. */
function guardVerify(argv) {
  const args = guardArgs(argv, {
    single: ["snapshot", "hash", "folder", "touches"],
    lists: [],
    flags: [],
  });
  const one = (n) => args?.single[n] ?? [];
  if (
    args === null ||
    args.positional.length > 0 ||
    one("snapshot").length !== 1 ||
    one("hash").length !== 1 ||
    one("folder").length !== 1
  )
    return { code: 2, err: [VERIFY_USAGE] };
  const snapPath = resolve(one("snapshot")[0]);
  const folder = one("folder")[0].replace(/\/+$/, "");
  if (!existsSync(snapPath))
    return { code: 2, err: [`evidence: ${one("snapshot")[0]}: no such file`] };
  // the file sits where the agent being guarded could write: only the id the orchestrator
  // recorded when it was written says it is the same file
  if (git(["hash-object", "--", snapPath]) !== one("hash")[0])
    return {
      code: 2,
      err: [
        `evidence: ${one("snapshot")[0]}: changed since it was recorded — the comparison cannot be trusted`,
      ],
    };
  let before;
  try {
    before = JSON.parse(readFileSync(snapPath, "utf8"));
  } catch {
    return { code: 2, err: [`evidence: ${one("snapshot")[0]}: not valid JSON`] };
  }
  toTop();
  const refused = restoreTouches(one("touches"), folder);
  if (refused.length > 0) return { code: 2, err: refused };
  const errors = [];
  const head = git(["rev-parse", "HEAD"]);
  if (head !== before.head) errors.push(`evidence: HEAD: moved from ${before.head} to ${head}`);
  const b = gitTry(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const branch = b.ok ? b.out.trim() : "";
  if (branch !== before.branch)
    errors.push(`evidence: branch: changed from '${before.branch}' to '${branch}'`);
  for (const p of trackedChanges(before.head, folder))
    errors.push(`evidence: ${p}: tracked file changed outside the evidence folder`);
  const known = new Set(before.untracked);
  for (const p of untrackedFiles())
    if (!known.has(p) && !inFolder(p, folder))
      errors.push(`evidence: ${p}: new untracked file outside the evidence folder`);
  if (hashOf(SETTINGS) !== before.settings)
    errors.push(
      `evidence: ${SETTINGS}: changed — most likely a permission answered with "don't ask again" during the run`,
    );
  if (configOf() !== before.config)
    errors.push("evidence: git config: changed — a setting was added, removed or changed");
  const hooks = hooksOf();
  for (const p of [...new Set([...Object.keys(before.hooks), ...Object.keys(hooks)])].sort())
    if (hooks[p] !== before.hooks[p]) errors.push(`evidence: ${p}: git hook changed`);
  if (errors.length > 0) return { code: 2, err: errors };
  return { code: 0, out: "" };
}

/** `guard <check> ...`: the first argument picks the check. */
function guard(argv) {
  const [check, ...rest] = argv;
  if (check === "objective") return guardObjective(rest);
  if (check === "commits") return guardCommits(rest);
  if (check === "snapshot") return guardSnapshot(rest);
  if (check === "verify") return guardVerify(rest);
  return { code: 2, err: [GUARD_USAGE] };
}

function main(argv) {
  const [sub, ...rest] = argv;
  const result =
    sub === "list"
      ? list(rest)
      : sub === "check"
        ? checkCommand(rest)
        : sub === "tools"
          ? tools(rest)
          : sub === "render"
            ? render(rest)
            : sub === "salvage"
              ? salvage(rest)
              : sub === "summary"
                ? summary(rest)
                : sub === "splice"
                  ? splice(rest)
                  : sub === "scan"
                    ? scan(rest)
                    : sub === "guard"
                      ? guard(rest)
                      : {
                          code: 2,
                          err: [
                            `evidence: unknown subcommand '${sub ?? ""}' — the subcommands are listed at the top of evidence.mjs`,
                          ],
                        };
  if (result.code === 0) process.stdout.write(result.out);
  else process.stderr.write(`${result.err.join("\n")}\n`);
  process.exit(result.code);
}

main(process.argv.slice(2));
