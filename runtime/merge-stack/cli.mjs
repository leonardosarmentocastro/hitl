#!/usr/bin/env node
// /hitl:merge-stack — the script's entry point, run in the operator's repository:
//
//   node runtime/merge-stack/cli.mjs <command> <umbrella MR URL | !N> [flags]
//
// Contract, shared by every command: one JSON object and a newline on stdout, exit 0, whenever a
// step was produced; every step has `kind` and a human `message`. Bad usage or a crash: one line
// on stderr, exit 1. A GitLab failure: exit 2 with a message on stderr (the request helper's).
//
// GITLAB_TOKEN and GITLAB_URL come from the environment; the project is the origin remote's,
// through the plugin's host rule. The token is never printed.
//
// Commands:
//   preflight <target> [--dry-run]   reads only

import { execFileSync } from "node:child_process";

import { createGitlab, parseTarget } from "./gitlab.mjs";
import { planWrites } from "./dryRun.mjs";
import { preflightStep, readStack } from "./preflight.mjs";

const USAGE =
  "usage: node runtime/merge-stack/cli.mjs preflight <umbrella MR URL | !N> [--dry-run]";

class UsageError extends Error {}

function originUrl() {
  try {
    const url = execFileSync("git", ["remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return url === "" ? null : url;
  } catch {
    return null;
  }
}

/**
 * Each command's positional arguments after the target, its flags, the flags it requires with a
 * value (`options`), and its run, given the parsed target and a client.
 */
const COMMANDS = {
  preflight: {
    args: 0,
    flags: ["--dry-run"],
    async run({ gitlab, iid, webBase, flags }) {
      const stack = await readStack(gitlab, iid);
      const step = preflightStep(stack, webBase);
      const result = { ...step, stack };
      if (flags.includes("--dry-run")) {
        result.writes = planWrites(stack);
        result.message += `\n\nWrites a run would make:\n${result.writes.join("\n")}`;
      }
      return result;
    },
  },
};

async function main(argv) {
  const [command, target, ...given] = argv;
  const spec = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : null;
  if (!spec) throw new UsageError(command ? `unknown command: ${command}. ${USAGE}` : USAGE);
  const options = {};
  const rest = [];
  for (let i = 0; i < given.length; i++) {
    if (!(spec.options ?? []).includes(given[i])) rest.push(given[i]);
    else if (i + 1 < given.length) options[given[i]] = given[++i];
  }
  for (const name of spec.options ?? []) {
    if (!options[name]?.trim()) throw new UsageError(`${name} needs a value. ${USAGE}`);
  }
  const flags = rest.filter((a) => a.startsWith("--"));
  const args = rest.filter((a) => !a.startsWith("--"));
  if (!target || args.length !== spec.args) throw new UsageError(USAGE);
  const unknown = flags.filter((f) => !spec.flags.includes(f));
  if (unknown.length > 0) throw new UsageError(`unknown flag: ${unknown[0]}. ${USAGE}`);

  const token = process.env.GITLAB_TOKEN;
  if (!token) {
    throw new UsageError(
      "GITLAB_TOKEN is not set. Create a GitLab access token with the api scope and export it.",
    );
  }
  const parsed = parseTarget(target, originUrl(), process.env);
  if (parsed.error) throw new UsageError(parsed.error);
  const { apiBase, project, webBase, iid } = parsed;
  const gitlab = createGitlab({ apiBase, project, token });
  return spec.run({ gitlab, iid, webBase, flags, args, options });
}

main(process.argv.slice(2)).then(
  (step) => {
    process.stdout.write(`${JSON.stringify(step)}\n`);
  },
  (err) => {
    const line = String(err?.message ?? err).split("\n")[0];
    process.stderr.write(`merge-stack: ${line}\n`);
    process.exitCode = 1;
  },
);
