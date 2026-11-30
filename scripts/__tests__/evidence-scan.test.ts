// scripts/__tests__/evidence-scan.test.ts
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "templates/scripts/evidence.mjs");
const folder = () => mkdtempSync(join(tmpdir(), "ev-scan-"));
const env = (text: string) => {
  const p = join(mkdtempSync(join(tmpdir(), "ev-env-")), ".env");
  writeFileSync(p, text);
  return p;
};
const scan = (dir: string, ...envFiles: string[]) =>
  spawnSync(
    "node",
    [SCRIPT, "scan", "--folder", dir, ...envFiles.flatMap((e) => ["--env-file", e])],
    {
      encoding: "utf8",
    },
  );

it("accepts a clean folder", () => {
  const d = folder();
  writeFileSync(join(d, "results.json"), '{"measured":"3000 abcdefgh"}');
  const r = scan(d, env("PORT=3000\nSHORT=abcdefgh\nEMPTY=\n# TOKEN=abcdefghijkl\n"));
  expect([r.status, r.stdout, r.stderr]).toEqual([0, "", ""]);
});

it("refuses a symlink, to a file or to a directory", () => {
  const d = folder();
  symlinkSync("/etc/hostname", join(d, "o1.txt"));
  symlinkSync(tmpdir(), join(d, "dir"));
  const r = scan(d);
  expect(r.status).toBe(2);
  expect(r.stderr.trim().split("\n").sort()).toEqual([
    `evidence: ${join(d, "dir")}: symlink`,
    `evidence: ${join(d, "o1.txt")}: symlink`,
  ]);
});

it.each(["TOKEN=abcdefghi", 'export TOKEN="abcdefghi"', "TOKEN = 'abcdefghi' "])(
  "finds the value of %s in a text file and never prints it",
  (line) => {
    const d = folder();
    mkdirSync(join(d, "sub"));
    writeFileSync(join(d, "sub", "run.txt"), "Authorization: abcdefghi\n");
    const e = env(`${line}\n`);
    const r = scan(d, e);
    expect(r.status).toBe(2);
    expect(r.stderr.trim()).toBe(
      `evidence: ${join(d, "sub", "run.txt")}: holds the value of TOKEN from ${e}`,
    );
    expect(r.stdout + r.stderr.replace(e, "")).not.toContain("abcdefghi");
  },
);

it("skips a binary file", () => {
  const d = folder();
  writeFileSync(
    join(d, "o1.png"),
    Buffer.concat([Buffer.from([0x89, 0x50, 0, 0]), Buffer.from("abcdefghi")]),
  );
  expect(scan(d, env("TOKEN=abcdefghi\n")).status).toBe(0);
});
