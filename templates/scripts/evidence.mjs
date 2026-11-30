#!/usr/bin/env node
// evidence.mjs <subcommand> ... — read the proof obligations a spec declares.
//
// Subcommands:
//   list [--kinds-file <path> | --kinds-dir <dir>] <spec>...
//     Print `none` when every spec is in the "none" form.
//
// Grammar. Every line loses a trailing `\r` and trailing spaces before it is matched. Lines
// inside a fenced block (a line starting with three backticks or `~~~`, to the next such line)
// are never headings, section starts, section ends or bullets.
//   section — a line `## Proof obligations` up to the next line starting `## `.
//   "none" form — the section's first non-blank line starts with `None beyond the tests.`
//     (end of line or a space after it) and some non-blank text follows it.
//
// Exit 0: the result on stdout, nothing on stderr. Exit 2: one line per reason on stderr,
// nothing on stdout; every reason found in the run is printed.
//   evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...
//   evidence: <spec>: no such file
//   evidence: <spec>: no '## Proof obligations' section — add the heading and 'None beyond the tests.' with one sentence saying why
//   evidence: <spec>: more than one '## Proof obligations' section
//   evidence: <spec>: '## Proof obligations' holds no obligation — list them or write 'None beyond the tests.' with one sentence saying why
//   evidence: <spec>: 'None beyond the tests.' needs one sentence saying why
//   evidence: unknown subcommand '<name>' — the subcommands are listed at the top of evidence.mjs
// This script imports nothing outside Node: it is copied alone into installed repositories.
import { existsSync, readFileSync } from "node:fs";

const SECTION = "## Proof obligations";
const NONE = "None beyond the tests.";
const LIST_USAGE =
  "evidence: usage: evidence.mjs list [--kinds-file <path> | --kinds-dir <dir>] <spec>...";

class UsageError extends Error {}

/** The file's lines, each without a trailing `\r` or trailing spaces. */
function readLines(path) {
  return readFileSync(path, "utf8")
    .split("\n")
    .map((l) => l.replace(/[ \r]+$/, ""));
}

const isFence = (line) => line.startsWith("```") || line.startsWith("~~~");

/** Each section headed by the line `heading`; `body` has every fenced line blanked. */
function sectionsOf(lines, heading) {
  const sections = [];
  let current = null;
  let fenced = false;
  lines.forEach((line, i) => {
    if (isFence(line)) {
      fenced = !fenced;
      if (current) current.body.push("");
      return;
    }
    if (fenced) {
      if (current) current.body.push("");
      return;
    }
    if (line.startsWith("## ")) {
      current = null;
      if (line === heading) {
        current = { start: i, body: [] };
        sections.push(current);
      }
      return;
    }
    if (current) current.body.push(line);
  });
  return sections;
}

/** The section of one spec: whether it is in the "none" form, its obligations, its errors. */
function parseSpec(path) {
  const result = { path, none: false, obligations: [], errors: [] };
  if (!existsSync(path)) {
    result.errors.push(`evidence: ${path}: no such file`);
    return result;
  }
  const sections = sectionsOf(readLines(path), SECTION);
  if (sections.length === 0) {
    result.errors.push(
      `evidence: ${path}: no '${SECTION}' section — add the heading and '${NONE}' with one sentence saying why`,
    );
    return result;
  }
  if (sections.length > 1) {
    result.errors.push(`evidence: ${path}: more than one '${SECTION}' section`);
    return result;
  }
  const body = sections[0].body;
  const first = body.findIndex((l) => l.trim() !== "");
  const firstLine = first === -1 ? "" : body[first];
  if (firstLine === NONE || firstLine.startsWith(`${NONE} `)) {
    const reason =
      firstLine.slice(NONE.length).trim() !== "" ||
      body.slice(first + 1).some((l) => l.trim() !== "");
    if (!reason) result.errors.push(`evidence: ${path}: '${NONE}' needs one sentence saying why`);
    else result.none = true;
    return result;
  }
  result.errors.push(
    `evidence: ${path}: '${SECTION}' holds no obligation — list them or write '${NONE}' with one sentence saying why`,
  );
  return result;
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
  if (args.positional.length === 0) return { code: 2, err: [LIST_USAGE] };
  const specs = args.positional.map(parseSpec);
  const errors = specs.flatMap((s) => s.errors);
  if (errors.length > 0) return { code: 2, err: errors };
  return { code: 0, out: "none\n" };
}

function main(argv) {
  const [sub, ...rest] = argv;
  const result =
    sub === "list"
      ? list(rest)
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
