// scripts/__tests__/docs.test.ts
// The README, the docs pages and the drawings: what would otherwise rot silently.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("the drawings", () => {
  for (const name of ["logo", "how-it-works"]) {
    it(`${name}.mjs reproduces its committed SVG byte for byte`, () => {
      const out = mkdtempSync(join(tmpdir(), "hitl-art-"));
      const r = spawnSync("node", [join(ROOT, `.github/art/${name}.mjs`), out]);
      expect(r.status).toBe(0);
      expect(r.stdout.toString()).toBe("");
      expect(readdirSync(out)).toEqual([`${name}.svg`]);
      expect(readFileSync(join(out, `${name}.svg`), "utf8")).toBe(read(`.github/art/${name}.svg`));
    });
    it(`${name}.svg holds still under reduced motion and carries no script`, () => {
      const svg = read(`.github/art/${name}.svg`);
      expect(svg).toContain("@media (prefers-reduced-motion:reduce)");
      expect(svg).not.toContain("<script");
    });
  }
});
