// scripts/__tests__/merge-stack/jobLog.test.ts — a CI job's log made readable, failures first.
// Ported from the original's jobLog.test.mjs.
import { describe, expect, it } from "vitest";
import { readJobLog } from "../../../runtime/merge-stack/jobLog.mjs";

const ESC = "\u001b";
let tick = 0;
/** One line as GitLab's timestamped trace writes it. */
const traced = (line: string, stream = "O") => {
  tick++;
  const ts = `2026-11-12T21:07:${String(tick % 60).padStart(2, "0")}.955027Z`;
  return `${ts} 01${stream} ${line}`;
};

/**
 * A quality job's trace failing one vitest test: the failure is followed by a DOM dump and the
 * coverage report, so the tail alone does not show it.
 */
const FIXTURE = [
  `section_start:1731445642:step_script\r${ESC}[0K${ESC}[36;1mExecuting "step_script" stage${ESC}[0;m`,
  `${ESC}[32;1m$ npm run verify${ESC}[0;m`,
  "> prettier --check .",
  "Checking formatting...",
  "All matched files use Prettier code style!",
  ` ${ESC}[32m✓${ESC}[39m src/app/clients/page.test.tsx (4 tests) 812ms`,
  ` ${ESC}[31m❯${ESC}[39m src/app/clients/[id]/Overview.test.tsx (6 tests | 1 failed) 1203ms`,
  `   ${ESC}[31m×${ESC}[39m Overview > shows the school banner 1003ms`,
  `${ESC}[31m⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯${ESC}[39m`,
  `${ESC}[41m${ESC}[1m FAIL ${ESC}[22m${ESC}[49m src/app/clients/[id]/Overview.test.tsx > Overview > shows the school banner`,
  `${ESC}[31mTestingLibraryElementError: Unable to find role="status" and name "School"${ESC}[39m`,
  ...Array.from({ length: 320 }, (_, i) => `    <div class="cell-${i}">`),
  ` ${ESC}[36m ❯ src/app/clients/[id]/Overview.test.tsx:${ESC}[2m42:18${ESC}[22m${ESC}[39m`,
  " Test Files  1 failed | 211 passed (212)",
  "% Coverage report from v8",
  ...Array.from(
    { length: 120 },
    (_, i) => `  ErrorBanner${i}.tsx |   100 |   100 |   100 |   100 |`,
  ),
  `section_end:1731445700:step_script\r${ESC}[0K`,
  `${ESC}[31;1mERROR: Job failed: exit code 1${ESC}[0;m`,
].map((line, i) => traced(line, i % 7 === 0 ? "E" : "O"));

const log = `${FIXTURE.join("\n")}\n`;

describe("readJobLog", () => {
  it("strips ANSI escapes and GitLab's timestamp prefix", () => {
    const { lines } = readJobLog(log);

    expect(lines).toHaveLength(FIXTURE.length);
    for (const line of lines) {
      expect(line).not.toMatch(new RegExp(ESC));
      expect(line).not.toMatch(/^2026-11-12T/);
      expect(line).not.toMatch(/section_(start|end):/);
    }
    expect(lines[1]).toBe("$ npm run verify");
  });

  it("lists the failure lines first, from before the tail", () => {
    expect(readJobLog(log).failures).toEqual([
      " ❯ src/app/clients/[id]/Overview.test.tsx (6 tests | 1 failed) 1203ms",
      "   × Overview > shows the school banner 1003ms",
      " FAIL  src/app/clients/[id]/Overview.test.tsx > Overview > shows the school banner",
      'TestingLibraryElementError: Unable to find role="status" and name "School"',
      "  ❯ src/app/clients/[id]/Overview.test.tsx:42:18",
      "ERROR: Job failed: exit code 1",
    ]);
  });

  it("finds lint, type and format failures", () => {
    const raw = [
      "/builds/web/src/app/page.tsx",
      "  12:5  error  'x' is assigned a value but never used  no-unused-vars",
      "  14:1  warning  Unexpected console statement  no-console",
      "src/app/page.tsx(3,7): error TS2322: Type 'string' is not assignable to type 'number'.",
      "[warn] src/app/page.tsx",
      "[warn] Code style issues found in the above file. Run Prettier with --write to fix.",
      "AssertionError: expected 1 to equal 2",
      "npm error Lifecycle script `verify` failed with error:",
    ].join("\n");

    expect(readJobLog(raw).failures).toEqual([
      "  12:5  error  'x' is assigned a value but never used  no-unused-vars",
      "src/app/page.tsx(3,7): error TS2322: Type 'string' is not assignable to type 'number'.",
      "[warn] src/app/page.tsx",
      "[warn] Code style issues found in the above file. Run Prettier with --write to fix.",
      "AssertionError: expected 1 to equal 2",
      "npm error Lifecycle script `verify` failed with error:",
    ]);
  });

  it("keeps each failure line once, and caps the list", () => {
    const raw = [
      ...Array.from({ length: 3 }, () => " FAIL  src/a.test.tsx > a"),
      ...Array.from({ length: 80 }, (_, i) => `Error: number ${i}`),
    ].join("\n");

    const { failures, failuresOmitted } = readJobLog(raw);

    expect(failures).toHaveLength(50);
    expect(failures[0]).toBe(" FAIL  src/a.test.tsx > a");
    expect(failures[1]).toBe("Error: number 0");
    expect(failuresOmitted).toBe(31);
  });
});
