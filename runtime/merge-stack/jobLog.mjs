// /hitl:merge-stack — a CI job's log made readable, ported from the original `jobLog.mjs`.
// GitLab's trace carries ANSI colours, a timestamp and stream prefix on every line
// (`2026-11-12T21:07:22.955027Z 01O `) and section markers. A failing test often sits hundreds of
// lines before the end (a DOM dump and the coverage report follow it), so the lines that name a
// failure are picked out to be read first. The log is data: nothing here acts on its content.

const PREFIX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z \d{2}[OE]\+? ?/;
const SECTION = /section_(?:start|end):\d+:[^\r]*\r?/g;
// eslint-disable-next-line no-control-regex -- matching ANSI escapes is the point
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

/** Lines that name a failure, by tool. */
const FAILURE = [
  /^\s*FAIL\s/, // vitest: the failing test
  /^\s*[×✗]\s/, // vitest: a failed test in the run list
  /^\s*❯\s/, // vitest: a failing file, or where it failed (file:line)
  /\b\w*Error:/, // Error:, AssertionError:, TestingLibraryElementError: …
  /^\s*\d+:\d+\s+error\s/, // eslint
  /\berror TS\d+/, // tsc
  /^\[warn\]/, // prettier --check
  /^npm (?:error|ERR!)/, // npm's own failure
  /\bERROR:/, // GitLab's "ERROR: Job failed", a coverage threshold
];

const FAILURES_SHOWN = 50;

/** One trace line as it reads on screen. */
function clean(line) {
  const plain = line.replace(PREFIX, "").replace(SECTION, "").replace(ANSI, "");
  // A carriage return redraws the line: what follows the last one is shown.
  return plain.replace(/\r$/, "").split("\r").pop();
}

/**
 * @param {string} raw a job's trace
 * @returns {{ lines: string[]; failures: string[]; failuresOmitted: number }} every line cleaned;
 *   the distinct failure lines in order, at most 50; how many more there were
 */
export function readJobLog(raw) {
  const lines = raw.replace(/\n$/, "").split("\n").map(clean);
  const found = [...new Set(lines.filter((line) => FAILURE.some((re) => re.test(line))))];
  return {
    lines,
    failures: found.slice(0, FAILURES_SHOWN),
    failuresOmitted: Math.max(0, found.length - FAILURES_SHOWN),
  };
}
