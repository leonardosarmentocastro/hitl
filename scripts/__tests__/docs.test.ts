// scripts/__tests__/docs.test.ts
// The README, the docs pages and the drawings: what would otherwise rot silently.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// README.md and every docs/*.md page (docs/superpowers/ is transient and not a page).
const PAGES = [
  "README.md",
  ...readdirSync(join(ROOT, "docs"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => `docs/${f}`),
];

// The text with every fenced code block's lines (fences included) blanked.
function blankFences(md: string): string {
  let fence: string | null = null;
  return md
    .split("\n")
    .map((line) => {
      const m = line.match(/^ {0,3}(`{3,}|~{3,})/);
      if (fence === null) {
        if (!m) return line;
        fence = m[1];
        return "";
      }
      if (
        m &&
        m[1][0] === fence[0] &&
        m[1].length >= fence.length &&
        !line.trim().slice(m[1].length)
      )
        fence = null;
      return "";
    })
    .join("\n");
}

// The text with fenced code blocks and inline code spans blanked: what is left is read as Markdown.
function outsideFences(md: string): string {
  return blankFences(md)
    .split("\n")
    .map((line) => line.replace(/(`+)[^`]*?\1/g, ""))
    .join("\n");
}

// Every Markdown link target and every <img src> value outside fences, in document order.
function links(md: string): string[] {
  const re = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|<img\b[^>]*?\bsrc="([^"]+)"/g;
  return [...outsideFences(md).matchAll(re)].map((m) => m[1] ?? m[2]);
}

// The GitHub slug of every heading outside fences (inline code kept: a heading may hold it).
function anchors(md: string): Set<string> {
  const seen = new Map<string, number>();
  const out = new Set<string>();
  for (const line of blankFences(md).split("\n")) {
    const m = line.match(/^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    if (!m) continue;
    const base = m[1]
      .toLowerCase()
      .replace(/[^\p{L}\p{N} _-]/gu, "")
      .replace(/ /g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n === 0 ? base : `${base}-${n}`);
  }
  return out;
}

// The links of `md` that do not resolve from the absolute directory `dir`.
function brokenIn(md: string, dir: string): string[] {
  return links(md).filter((link) => {
    if (/^(https?:|mailto:)/.test(link)) return false;
    const hash = link.indexOf("#");
    const path = decodeURIComponent(hash === -1 ? link : link.slice(0, hash));
    const anchor = hash === -1 ? null : link.slice(hash + 1);
    if (path === "") return anchor !== null && !anchors(md).has(anchor);
    const target = resolve(dir, path);
    if (!existsSync(target)) return true;
    if (anchor === null || !target.endsWith(".md") || !statSync(target).isFile()) return false;
    return !anchors(readFileSync(target, "utf8")).has(anchor);
  });
}

// For the first table after the line that equals `heading` (outside fences), the first cell
// of every body row with its backticks removed.
function firstCells(md: string, heading: string): string[] {
  const lines = blankFences(md).split("\n");
  let i = lines.indexOf(heading);
  if (i === -1) return [];
  while (i < lines.length && !lines[i].trimStart().startsWith("|")) i++;
  const cells: string[] = [];
  for (i += 2; i < lines.length && lines[i].trimStart().startsWith("|"); i++)
    cells.push(lines[i].trim().slice(1).split("|")[0].replace(/`/g, "").trim());
  return cells;
}

const broken = (page: string) => brokenIn(read(page), dirname(join(ROOT, page)));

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

describe("the link reader", () => {
  const md = [
    "# Title",
    "",
    "[a](docs/x.md#the-part) ![i](pic.svg) [ext](https://e.com) [m](mailto:a@b.c)",
    '<p align="center"><img src=".github/art/logo.svg" alt="x" /></p>',
    "```markdown",
    "## Not a heading",
    "[nope](missing.md)",
    "```",
    "## `/hitl:init` — what it writes!",
  ].join("\n");
  it("reads Markdown links and image sources, outside fences only", () => {
    expect(links(md)).toEqual([
      "docs/x.md#the-part",
      "pic.svg",
      "https://e.com",
      "mailto:a@b.c",
      ".github/art/logo.svg",
    ]);
  });
  it("slugs headings the way GitHub does, outside fences only", () => {
    expect([...anchors(md)]).toEqual(["title", "hitlinit--what-it-writes"]);
  });
  it("does not read link syntax quoted in inline code", () => {
    expect(links("a `[<label>](<url>)` line and [real](a.md)")).toEqual(["a.md"]);
  });
  it("reports what does not resolve, and only that", () => {
    const dir = mkdtempSync(join(tmpdir(), "hitl-links-"));
    writeFileSync(join(dir, "a.md"), "# A\n\n## Real part\n");
    mkdirSync(join(dir, "sub"));
    const page = [
      "## Local",
      "[1](a.md) [2](a.md#real-part) [3](sub/) [4](#local)",
      "[5](https://e.com) [6](mailto:a@b.c)",
      "[7](gone.md) [8](a.md#no-such-part) [9](nosuch/) [10](#nowhere)",
    ].join("\n");
    expect(brokenIn(page, dir)).toEqual(["gone.md", "a.md#no-such-part", "nosuch/", "#nowhere"]);
  });
});

describe("the pages", () => {
  it("there are five docs pages", () => {
    expect(PAGES.filter((p) => p.startsWith("docs/")).sort()).toEqual([
      "docs/developing.md",
      "docs/evidence.md",
      "docs/how-it-works.md",
      "docs/install-into-repo.md",
      "docs/updating.md",
    ]);
  });
  for (const page of PAGES)
    it(`${page} has no broken relative link or anchor`, () => {
      expect(broken(page)).toEqual([]);
    });
  for (const page of PAGES.filter((p) => p.startsWith("docs/")))
    it(`${page} opens with a TL;DR of at most five bullets`, () => {
      const text = outsideFences(read(page));
      const first = text.match(/^## .*$/m)?.[0];
      expect(first).toBe("## TL;DR");
      const body = text.split("## TL;DR")[1].split(/^## /m)[0];
      const bullets = body.split("\n").filter((l) => /^- /.test(l));
      expect(bullets.length).toBeGreaterThan(0);
      expect(bullets.length).toBeLessThanOrEqual(5);
    });
});

describe("the README", () => {
  const readme = read("README.md");
  const files = (dir: string) =>
    readdirSync(join(ROOT, dir))
      .filter((f) => f.endsWith(".md"))
      .map((f) => f.slice(0, -3))
      .sort();

  it("is at most 150 lines", () => {
    expect(readme.trimEnd().split("\n").length).toBeLessThanOrEqual(150);
  });
  it("lists the commands a person types, then the ones the chain runs", () => {
    expect(firstCells(readme, "### You type these")).toEqual(
      [
        "brainstorming",
        "grill-me",
        "implement-stack",
        "merge-stack",
        "init",
        "diff",
        "customize",
        "help",
        "cleanup",
      ].map((c) => `/hitl:${c}`),
    );
    expect(firstCells(readme, "### The chain runs these for you")).toEqual(
      ["review-spec", "review-plan", "handover", "review-slice", "umbrella-pr"].map(
        (c) => `/hitl:${c}`,
      ),
    );
  });
  it("lists every command file and no other", () => {
    const listed = [
      ...firstCells(readme, "### You type these"),
      ...firstCells(readme, "### The chain runs these for you"),
    ];
    expect(listed.sort()).toEqual(
      files("commands")
        .map((c) => `/hitl:${c}`)
        .sort(),
    );
  });
  it("lists every agent file and no other", () => {
    expect(firstCells(readme, "## Agents").sort()).toEqual(files("agents"));
  });
  it("reads first cells only: a name in prose is not a listing", () => {
    const md =
      "help and evidence in prose\n\n## Agents\n\n| Agent | Does |\n|---|---|\n| `fixer` | x |\n";
    expect(firstCells(md, "## Agents")).toEqual(["fixer"]);
  });
  it("gives both drawings alt text", () => {
    for (const src of [".github/art/logo.svg", ".github/art/how-it-works.svg"]) {
      const tag = readme.match(
        new RegExp(`<img[^>]*src="${src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`),
      )?.[0];
      expect(tag).toMatch(/alt="[^"]{20,}"/);
    }
    const acts = readme.match(/<img[^>]*src="\.github\/art\/how-it-works\.svg"[^>]*>/)?.[0] ?? "";
    for (const act of ["interview", "findings", "verdict", "build"])
      expect(acts.toLowerCase()).toContain(act);
  });
});
