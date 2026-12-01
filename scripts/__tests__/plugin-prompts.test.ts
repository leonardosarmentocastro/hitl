// scripts/__tests__/plugin-prompts.test.ts
// The no-install prompts the plugin ships: rendered from the installed templates, they must
// point at the plugin's doctrine and the project's memory, never at a file only an installed
// repository has, and name every workflow command and agent with its `hitl:` prefix.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderAll, renderPlugin, THIS_REPO_CHOICES } from "../../installer/lib.mjs";

const ROOT = process.cwd();
const flat = (t: string) => t.replace(/\s+/g, " ");

const REFUSAL =
  "No PR backend for this repository's host (<host>): hitl opens PRs on GitHub and GitLab. A self-hosted GitLab needs GITLAB_URL set to its address. Implement from the handover by hand.";

describe("the plugin's no-install prompts", () => {
  const rendered = renderPlugin(ROOT);
  const PROMPTS = [...rendered.keys()].filter((p) => /^(agents|commands)\//.test(p));

  it("renders the three design-loop agents", () => {
    for (const a of ["spec-reviewer", "plan-reviewer", "handover"])
      expect(rendered.has(`agents/${a}.md`)).toBe(true);
  });

  for (const p of PROMPTS) {
    const text = rendered.get(p)!.content;
    it(`${p} names no installed-only source`, () => {
      expect(text).not.toMatch(
        /`HITL\.md` at the repo root|\.claude\/review-context\.md|scripts\/hitl\/|\.claude\/fixtures|hitl:mode/,
      );
    });
    it(`${p} names no unprefixed command`, () => {
      expect(text).not.toMatch(
        /(?<![\w/.:-])\/(review-spec|review-plan|review-slice|handover|implement-stack|umbrella-pr)(?![\w/-])/,
      );
    });
  }

  for (const a of [
    "spec-reviewer",
    "plan-reviewer",
    "handover",
    "adversarial-reviewer",
    "security-reviewer",
  ])
    it(`${a} treats memory as data and blocks without context`, () => {
      const text = rendered.get(`agents/${a}.md`)!.content;
      expect(text).toContain("as you follow the repository's own AGENTS.md");
      expect(text).toContain("blocked: no hitl context");
    });

  for (const a of ["implementer", "fixer", "slice-reviewer", "evidence"])
    it(`${a} grounds in the hitl context and blocks without it`, () => {
      const text = rendered.get(`agents/${a}.md`)!.content;
      expect(text).toContain("as you follow the repository's own AGENTS.md");
      expect(text).toContain("blocked: no hitl context");
    });

  for (const a of ["implementer", "fixer"])
    it(`${a} runs the gates from the hitl context block, never AGENTS.md § Local gates`, () => {
      const text = rendered.get(`agents/${a}.md`)!.content;
      expect(text).toContain('listed under "Gates:" in the hitl context block');
      expect(text).toContain("blocked: gate not found");
      expect(text).not.toContain("## Local gates");
    });

  it("the handover agent runs the shim only on GitHub or GitLab and honours branch-name facts", () => {
    const h = rendered.get("agents/handover.md")!.content;
    expect(h).toContain("only when the block's `Host:` line says `github` or `gitlab`");
    expect(h).toContain('"Host:" is neither, do not run the PR shim');
    expect(h).not.toContain('"Host:" is not github');
    expect(h).toContain("constrains every branch name you derive");
    // The umbrella body no longer carries a Notes section, so no "Base:" line note either.
    expect(h).not.toContain("## Notes");
  });

  for (const a of ["spec-reviewer", "plan-reviewer"])
    it(`${a} says when no review context is recorded`, () => {
      expect(rendered.get(`agents/${a}.md`)!.content).toContain(
        "no project review context recorded",
      );
    });

  for (const c of ["review-spec", "review-plan"])
    it(`commands/${c}.md checks the hitl context first and dispatches the hitl agent`, () => {
      const text = rendered.get(`commands/${c}.md`)?.content ?? "";
      expect(text).toContain("--require no-install,gates --format brief");
      expect(text).toContain(`run this repository's own ${c} command (no hitl: prefix) instead.`);
      expect(text).toContain("no confirmed gates on this machine");
      expect(text).toContain(
        'Read the file on the "Doctrine:" line in full unless this session already has',
      );
      expect(text).toContain(
        "`hitl:" + (c === "review-spec" ? "spec-reviewer" : "plan-reviewer") + "`",
      );
      expect(text).toContain("**Reviewed:** round");
    });

  it("commands/review-spec.md names `hitl:adversarial-reviewer`", () => {
    expect(rendered.get("commands/review-spec.md")!.content).toContain(
      "`hitl:adversarial-reviewer`",
    );
  });

  it("commands/handover.md hands over with the no-install launch line", () => {
    const h = rendered.get("commands/handover.md")?.content ?? "";
    expect(h).toContain("/hitl:implement-stack docs/superpowers/handover/<feature>.md");
    expect(h).toContain("No hitl session is registered for this worktree");
    expect(h).toContain("When the block's `Host:` is neither `github` nor `gitlab`");
    expect(h).toContain(`/hitl:implement-stack will refuse: ${REFUSAL}`);
    expect(h).toContain("`hitl:handover`");
    expect(h).toContain("Worktree: none");
    expect(h).toContain(
      'Read the file on the "Doctrine:" line in full unless this session already has',
    );
  });

  for (const c of ["implement-stack", "review-slice", "umbrella-pr"])
    it(`commands/${c}.md checks the hitl context first and loads the doctrine`, () => {
      const text = rendered.get(`commands/${c}.md`)?.content ?? "";
      const pr = c !== "review-slice";
      expect(text).toContain(
        `--require ${pr ? "no-install,host,gates" : "no-install,gates"} --format brief`,
      );
      expect(text).toContain(`run this repository's own ${c} command (no hitl: prefix) instead.`);
      expect(text.includes('refused: "no-backend"')).toBe(pr);
      expect(text.includes(REFUSAL)).toBe(pr);
      expect(text).toContain(
        'Read the file on the "Doctrine:" line in full unless this session already has',
      );
    });

  it("commands/review-slice.md runs the second step with the plugin's scripts and agents", () => {
    const text = rendered.get("commands/review-slice.md")!.content;
    for (const s of [
      '"${CLAUDE_PLUGIN_ROOT}/runtime/review-mode.sh"',
      '"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh" view',
      "`hitl:adversarial-reviewer`",
      "`hitl:security-reviewer`",
    ])
      expect(text).toContain(s);
  });

  it("commands/umbrella-pr.md opens the umbrella on the recorded base, never on main", () => {
    const umbrella = rendered.get("commands/umbrella-pr.md")?.content ?? "";
    expect(umbrella).toContain('--base "<Base>"');
    expect(umbrella).not.toMatch(/--base main/);
    expect(umbrella).toContain("nothing is archived, pushed or opened");
  });

  it("commands/implement-stack.md opens PRs through the plugin shim with memory sections", () => {
    const stack = rendered.get("commands/implement-stack.md")?.content ?? "";
    expect(stack).toContain('"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh" create');
    expect(stack).toContain("pr-section fact");
    expect(stack).toContain("_not captured_");
    for (const a of ["implementer", "fixer"]) expect(stack).toContain("`hitl:" + a + "`");
    const body = stack.slice(stack.indexOf("Body (write it"));
    const section = body.indexOf("<one section per pr-section fact");
    expect(section).toBeGreaterThan(body.indexOf("## Needs you"));
    expect(section).toBeLessThan(body.indexOf("<details>"));
    expect(stack.indexOf("--require no-install,host,gates")).toBeGreaterThan(-1);
    expect(stack.indexOf("--require no-install,host,gates")).toBeLessThan(
      stack.indexOf("git fetch"),
    );
  });

  it("the umbrella and stack commands archive the documents and build the wipe PR", () => {
    const u = rendered.get("commands/umbrella-pr.md")!.content;
    expect(u).toContain('runtime/wipe.mjs" build --repo "$PWD" --feature-branch');
    expect(u).toContain("Required before merge: <ref>");
    expect(u.indexOf("runtime/wipe.mjs")).toBeGreaterThan(
      u.indexOf("--require no-install,host,gates"),
    );
    expect(u.indexOf("git fetch -q --prune origin")).toBeLessThan(u.indexOf("runtime/wipe.mjs"));
    expect(u.indexOf("git fetch -q --prune origin")).toBeGreaterThan(-1);
    expect(u).toContain("--no-push");
    expect(u).toContain("not built in a dry run");
    expect(rendered.get("commands/implement-stack.md")!.content).toContain(
      'runtime/wipe.mjs" archive --repo "$PWD"',
    );
    expect(rendered.get("commands/implement-stack.md")!.content).toContain(
      "only the wipe builder pushes it",
    );
    const installed = renderAll(ROOT, THIS_REPO_CHOICES);
    const iu = installed.get(".claude/commands/umbrella-pr.md")!.content;
    expect(iu).toContain("node scripts/hitl/wipe.mjs build");
    expect(iu).not.toContain("runtime/wipe.mjs");
    expect(iu).not.toContain("archive the feature's documents");
    expect(installed.get(".claude/commands/implement-stack.md")!.content).not.toContain(
      'wipe.mjs" archive',
    );
  });

  it("a fix-up round always rebuilds the wipe through /hitl:umbrella-pr", () => {
    const stack = rendered.get("commands/implement-stack.md")!.content;
    const fixup = stack.slice(stack.indexOf("## Fix-up"), stack.indexOf("## Never"));
    expect(fixup).toContain("always run `/hitl:umbrella-pr`");
    const installed = renderAll(ROOT, THIS_REPO_CHOICES).get(
      ".claude/commands/implement-stack.md",
    )!.content;
    const installedFixup = installed.slice(
      installed.indexOf("## Fix-up"),
      installed.indexOf("## Never"),
    );
    expect(installedFixup).toContain("always run `/umbrella-pr`");
  });

  it("a fix-up keeps a slice's evidence current", () => {
    const installed = renderAll(ROOT, THIS_REPO_CHOICES);
    for (const [text, script, shim] of [
      [
        rendered.get("commands/implement-stack.md")!.content,
        'node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs"',
        '"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh"',
      ],
      [
        installed.get(".claude/commands/implement-stack.md")!.content,
        "node scripts/hitl/evidence.mjs",
        "scripts/hitl/pr.sh",
      ],
    ] as const) {
      const f = text.slice(text.indexOf("## Fix-up"), text.indexOf("## Never"));
      const i = (s: string) => f.indexOf(s);
      expect(i("§ 0a")).toBeGreaterThan(-1);
      expect(i("§ 0a")).toBeLessThan(i("git checkout -q <branch>"));
      for (const s of [
        "ev1",
        "ev2",
        "<S>/published/results.json",
        "<S>/evidence.md",
        "<S>/needs-you.md",
        "absent on purpose",
        'rmdir "<F>"',
        'mv "<S>/published" "<F>"',
        `${script} guard commits --base <previous tip> --head HEAD --folder docs/superpowers/evidence`,
        `${script} guard objective --base <previous tip> --head HEAD`,
        "git show <B>:docs/superpowers/evidence/<feature>/slice-<N>/results.json",
        "nothing is committed",
      ])
        expect(f).toContain(s);
      expect(i(`${script} guard commits`)).toBeGreaterThan(i("git checkout -q <branch>"));
      expect(f).not.toContain("`evidence` markers");
      expect(i("out of the tree")).toBeGreaterThan(-1);
      expect(i("out of the tree")).toBeLessThan(i("git checkout -q <branch>"));
      expect(f).toContain("whether or not the evidence is measured again");
      expect(f).toContain("':(exclude)docs/superpowers'");
      expect(f).toContain(`${script} splice`);
      expect(f).toContain(`${shim} view <number>`);
      expect(f).toContain("Evidence was measured again after this fix-up.");
      expect(f).toContain("not measured again");
      expect(i(`${shim} blob-url`)).toBeGreaterThan(-1);
      expect(f).not.toContain("The PR body is not rewritten.");
      expect(f).toContain('`git merge-base "<parent>" "<previous tip>"`');
      expect(f).toContain("STOP slice <N>: evidence commit $c above the previous tip");
      expect(f).not.toContain("it records the `docs(evidence): slice <N>` commit of an earlier");
      expect(f).toContain('[ -f "<S>/published/results.json" ]');
      expect(f).not.toContain("You are\nnot on `<B>`");
    }
  });

  it("commands/review-plan.md hands over on convergence by the same rules", () => {
    const rp = rendered.get("commands/review-plan.md")!.content;
    for (const s of [
      "Worktree: none",
      "No hitl session is registered for this worktree",
      "When the block's `Host:` is neither `github` nor `gitlab`",
      `/hitl:implement-stack will refuse: ${REFUSAL}`,
      "/hitl:implement-stack docs/superpowers/handover/<feature>.md",
    ])
      expect(rp).toContain(s);
  });

  it("the bare backticked word evidence names the agent in every template, nothing else", () => {
    for (const [p, { content }] of rendered) {
      if (!/^(agents|commands|doctrine)\//.test(p)) continue;
      for (const line of content.split("\n").filter((l) => l.includes("`hitl:evidence`")))
        expect(line, p).toMatch(/[Ss]pawn|agent/);
    }
  });

  for (const [form, text] of [
    [
      "installed",
      renderAll(ROOT, THIS_REPO_CHOICES).get(".claude/agents/evidence.md")?.content ?? "",
    ],
    ["plugin", rendered.get("agents/evidence.md")?.content ?? ""],
  ])
    it(`the evidence agent (${form}) has no fixed tool list and carries its rules`, () => {
      const front = text.slice(0, text.indexOf("\n---", 4));
      expect(front).toContain("name: evidence");
      expect(front).not.toMatch(/^tools:/m);
      for (const s of [
        "results.json",
        "not-measured",
        "exactly as the brief gives them",
        "Write nothing outside",
        "No prose for the PR",
        "credentials, tokens or real personal data",
        "Stop every process you started",
        "Reuse its row labels",
        "Restore nothing",
      ])
        expect(text).toContain(s);
    });
});

describe("the install prompts no longer ask about the CI wipe job", () => {
  for (const p of ["commands/init.md", "commands/customize.md"]) {
    it(`${p} names neither the job, the ci answer nor the --ci argument`, () => {
      const text = readFileSync(join(ROOT, p), "utf8");
      expect(text).not.toContain("wipe-superpowers-docs");
      expect(text).not.toContain('"ci":');
      expect(text).not.toContain("--ci");
    });
  }
});

describe("/hitl:init points an earlier-layout collision to --adopt", () => {
  it("says adopt moves the doctrine or reviewer context in the way", () => {
    const text = readFileSync(join(ROOT, "commands/init.md"), "utf8");
    expect(text).toContain(
      "A doctrine or reviewer context from the earlier layout is in the way: `/hitl:init --adopt` moves it.",
    );
  });
});

describe("/hitl:init accepts a GitLab repository", () => {
  it("checks the token, writes the provider and hints GITLAB_URL; no v1-only refusal", () => {
    const text = readFileSync(join(ROOT, "commands/init.md"), "utf8");
    expect(text).toContain("GITLAB_TOKEN");
    expect(text).toContain('"provider": "<github|gitlab>"');
    expect(text).toContain("GITLAB_URL");
    expect(text).not.toContain("in v1");
  });
});

describe("the umbrella PR body says where the documents go", () => {
  it("the installed handover agent no longer promises removal from main after merge", () => {
    const text = renderAll(ROOT, THIS_REPO_CHOICES).get(".claude/agents/handover.md")!.content;
    expect(text).not.toContain("removed from `main` after merge");
    // The umbrella body has no Notes section any more: it neither promises a removal nor
    // calls itself the durable record.
    expect(text).not.toContain("## Notes");
    expect(text).not.toContain("durable record");
  });
});

describe("the plugin runs on GitLab without an install", () => {
  function filesUnder(dir: string): string[] {
    return readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
      .map((p) => join(ROOT, dir, p))
      .filter((p) => statSync(p).isFile());
  }

  it("no command, agent, template, the README or a docs page still refuses every host but GitHub", () => {
    const files = [
      ...filesUnder("commands"),
      ...filesUnder("agents"),
      ...filesUnder("templates"),
      join(ROOT, "README.md"),
      ...readdirSync(join(ROOT, "docs"))
        .filter((f) => f.endsWith(".md"))
        .map((f) => join(ROOT, "docs", f)),
    ];
    const offenders = files.filter((f) => {
      const t = readFileSync(f, "utf8");
      return (
        t.includes("issues/19") ||
        t.includes("not-github") ||
        t.includes("--require no-install,github")
      );
    });
    expect(offenders).toEqual([]);
  });

  for (const c of ["implement-stack", "umbrella-pr"])
    it(`commands/${c}.md requires a host with a backend and prints the refusal line`, () => {
      const text = readFileSync(join(ROOT, `commands/${c}.md`), "utf8");
      expect(text).toContain("--require no-install,host,gates");
      expect(text).toContain('refused: "no-backend"');
      expect(text).toContain(REFUSAL);
      expect(text).toContain("If the output also has a `problem`, print it");
    });
});

describe("/hitl:diff and the move to .hitl/", () => {
  const text = readFileSync(join(ROOT, "commands/diff.md"), "utf8");
  it("carries the fixed copy", () => {
    expect(text).toContain("moved from <from>");
    expect(text).toContain(
      "hitl's files now live in `.hitl/`. Everyone working on this repository must update the hitl plugin to 0.3.0 or newer; an older plugin no longer recognises this repository as installed.",
    );
    expect(text).toContain(
      "`CLAUDE.md` has no `@HITL.md` line, so nothing there was changed; if the doctrine should load, add `@.hitl/HITL.md`.",
    );
    expect(text).toContain('refused: "move-collision"');
    expect(text).toContain("leftovers");
  });
});

const UPGRADE = "This repository uses an older hitl layout. Run /hitl:diff --apply to upgrade it.";

describe("the old layout is refused with one message", () => {
  for (const c of ["brainstorming", "grill-me", "customize", "cleanup", "help", "init"])
    it(`/hitl:${c} carries it`, () => {
      expect(readFileSync(join(ROOT, `commands/${c}.md`), "utf8")).toContain(UPGRADE);
    });
  it("/hitl:init --adopt stops on state `old layout` with it, before asking", () => {
    const text = readFileSync(join(ROOT, "commands/init.md"), "utf8");
    const adopt = text.slice(text.indexOf("## `--adopt`"), text.indexOf("## 2. "));
    const step4 = adopt.slice(adopt.indexOf("\n4. "), adopt.indexOf("\n5. "));
    expect(step4).toContain("State `old layout`");
    expect(step4).toContain(UPGRADE);
    expect(step4.indexOf("State `old layout`")).toBeLessThan(step4.indexOf("Any other state"));
    const refusal = adopt.slice(adopt.indexOf('refused: "manifest-present"'));
    expect(refusal.slice(0, refusal.indexOf("\n   - exit"))).toContain('`layout: "old"`');
    expect(refusal.slice(0, refusal.indexOf("\n   - exit"))).toContain("the upgrade message");
  });
  it("/hitl:diff does not refuse", () => {
    expect(readFileSync(join(ROOT, "commands/diff.md"), "utf8")).not.toContain(UPGRADE);
  });
});

describe("/hitl:init --adopt and the move to .hitl/", () => {
  const text = readFileSync(join(ROOT, "commands/init.md"), "utf8");
  it("carries the fixed copy", () => {
    expect(text).toContain('refused: "move-collision"');
    expect(text).toContain("moved <from> → <to>");
    expect(text).toContain(
      "The agents and commands in `.claude/` still name the old paths. `/hitl:diff` shows them as locally edited: take the upstream text for those lines.",
    );
    expect(text).toContain(
      "`CLAUDE.md` has no `@HITL.md` line, so nothing there was changed; if the doctrine should load, add `@.hitl/HITL.md`.",
    );
  });
  it("asks the testing question from the doctrine at its old place when it has not moved yet", () => {
    const adopt = text.slice(text.indexOf("## `--adopt`"), text.indexOf("## 2. "));
    const step4 = adopt.slice(adopt.indexOf("\n4. "), adopt.indexOf("\n5. "));
    expect(step4).toContain(
      "If `.hitl/HITL.md` is absent, read `HITL.md` at the repository root instead: the move to `.hitl/` runs later, in step 5.",
    );
  });
});

describe("/hitl:diff shows the release notes", () => {
  const text = readFileSync(join(ROOT, "commands/diff.md"), "utf8");
  it("prints them and carries them in the upgrade PR", () => {
    expect(text).toContain("What changed:");
    expect(text).toContain("every section in range, verbatim");
    expect(text).toContain("when `notes` is empty");
    expect(text).not.toContain("one or two sentences from the plugin's release notes if present");
  });
});

describe("the implementer and the fixer get the session's tools and the obligations", () => {
  const installed = renderAll(ROOT, THIS_REPO_CHOICES);
  const plugin = renderPlugin(ROOT);
  const bothForms = (agent: string): [string, string][] => [
    ["installed", installed.get(`.claude/agents/${agent}.md`)?.content ?? ""],
    ["plugin", plugin.get(`agents/${agent}.md`)?.content ?? ""],
  ];
  for (const a of ["implementer", "fixer"])
    for (const [form, text] of bothForms(a))
      it(`${a} (${form}) has the session's tools and the rule that bounds them`, () => {
        expect(text.slice(0, text.indexOf("\n---", 4))).not.toMatch(/^tools:/m);
        expect(text).toContain("only to build and measure this slice");
        expect(text).toContain("No write through a connector");
        expect(text).toContain("docs/superpowers/evidence/");
        expect(text).toContain("absent on purpose");
      });
  for (const [form, text] of bothForms("implementer"))
    it(`implementer (${form}) works toward the obligations and reports what it could not satisfy`, () => {
      expect(text).toContain("Your measurements are scratch");
      expect(text).toContain("unsatisfied: O<N> · <what> — <what blocks it>");
    });
  for (const [form, text] of bothForms("fixer"))
    it(`fixer (${form}) answers a repair brief row by row`, () => {
      expect(text).toContain("## The evidence repair pass");
      expect(text).toContain("O<N> · <label> — fixed");
      expect(text).toContain("O<N> · <label> — blocked: <reason>");
    });
});

describe("/implement-stack proves each slice's obligations", () => {
  const rendered = renderPlugin(ROOT);
  for (const [form, text, ev, shim] of [
    [
      "installed",
      renderAll(ROOT, THIS_REPO_CHOICES).get(".claude/commands/implement-stack.md")!.content,
      "node scripts/hitl/evidence.mjs",
      "scripts/hitl/pr.sh",
    ],
    [
      "plugin",
      rendered.get("commands/implement-stack.md")!.content,
      'node "${CLAUDE_PLUGIN_ROOT}/runtime/evidence.mjs"',
      '"${CLAUDE_PLUGIN_ROOT}/runtime/pr/pr.sh"',
    ],
  ] as const) {
    it(`implement-stack (${form}) checks the tools first and freezes the objective from the parent`, () => {
      const i = (s: string) => text.indexOf(s);
      expect(i("## 0a. The evidence tools")).toBeGreaterThan(i("## 0. Read the handover"));
      expect(i("## 0a. The evidence tools")).toBeLessThan(i("## 1. For each slice"));
      expect(i(`${ev} tools`)).toBeGreaterThan(i("## 0a."));
      expect(text).toContain('mktemp -d "${TMPDIR:-/tmp}/hitl-evidence.XXXXXX"');
      expect(text).toContain("search for it once");
      expect(text).toContain("missingCommands");
      expect(i("**Freeze the objective.**")).toBeGreaterThan(i("**a. Branch.**"));
      expect(i("**Freeze the objective.**")).toBeLessThan(i("**b. Implement.**"));
      expect(text).toContain("never read from the slice branch");
      expect(text).toContain("for every slice, whether or not its plan proves anything");
      const written = '> "<HITL_TMP>/objective-<N>.json"'; // the one place the objective file is written
      expect(text.split(written)).toHaveLength(2);
      if (form === "installed") {
        // kinds are in AGENTS.md: read at a commit, from a checkout of it, slice by slice
        expect(text).toContain('git worktree add -q --detach "<HITL_TMP>/parent" "<O>"');
        expect(i(written)).toBeGreaterThan(i("**Freeze the objective.**"));
      } else {
        // kinds are in no commit: resolved once in § 0a, never again
        expect(text).not.toContain('"<HITL_TMP>/parent" "<O>"');
        expect(text).toContain("resolved once, before the first slice");
        expect(i(written)).toBeGreaterThan(i("## 0a."));
        expect(i(written)).toBeLessThan(i("## 1. For each slice"));
      }
      expect(text).toContain("unsatisfied:");
    });

    it(`implement-stack (${form}) runs the evidence step after the last fixer, inside its guards`, () => {
      const i = (s: string) => text.indexOf(s);
      const order = [
        "**d2. Second fix",
        "**ev. Evidence.**",
        "**ev1.",
        "**ev2.",
        "**ev3.",
        "**ev4.",
        "**ev5.",
        "**ev6.",
        "**ev7.",
        "**ev8.",
        "**ev9.",
        "**e. Push and open the PR.**",
      ];
      order.forEach((s, n) => n && expect(i(s), s).toBeGreaterThan(i(order[n - 1])));
      // the two guard calls run on every slice: they sit in ev1, above the first sentence that
      // limits anything to slices with obligations
      const only = i("only when the slice's objective has obligations");
      for (const call of [
        `${ev} guard commits --base "<BASE>"`,
        `${ev} guard objective --base "<O>"`,
      ]) {
        expect(i(call), call).toBeGreaterThan(i("**ev1."));
        expect(i(call), call).toBeLessThan(only);
      }
      expect(only).toBeLessThan(i("**ev2."));
      expect(only).toBeLessThan(i("**e. Push and open the PR.**"));
      expect(text).toContain("on every slice, whether or not its objective has obligations");
      for (const s of [
        `${ev} render`,
        `${ev} scan`,
        `${shim} blob-url`,
        "--objective",
        "--feature <feature> --slice <N>",
        'git commit -q -m "docs(evidence): slice <N>"',
        `${ev} guard commits --base "<BASE>" --head HEAD --folder docs/superpowers/evidence`,
        `${ev} guard objective --base "<O>" --head HEAD`,
        `${ev} guard snapshot --out "<S>/snapshot.json" --folder "<F>"`,
        `${ev} guard verify --snapshot "<S>/snapshot.json" --hash "<SNAP>" --folder "<F>"`,
        'git hash-object "<S>/snapshot.json"   # <SNAP>',
        'mv "<F>" "<S>/published"',
        "absent on purpose",
        "Nothing is committed here",
        ".claude/settings.local.json",
        "retried once",
        "There is never a second repair pass",
        "git revert --no-edit --no-commit",
        "a broken rule, not a failing row",
        "Evidence never stops the stack",
        "when in doubt you create it",
        "--exclude-standard --directory | grep -zv '/$' | grep -zE",
        "inside an ignored folder",
      ])
        expect(text, s).toContain(s);
      // ev9: a refused scan stops before anything is staged; a failed link or render stops too
      const ev9 = text.slice(i("**ev9."), i("**e. Push and open the PR.**"));
      expect(ev9).not.toMatch(/\|\| echo "STOP/);
      const add = ev9.indexOf('git add -- "<F>"');
      expect(add).toBeGreaterThan(0);
      for (const line of ev9.split("\n").filter((l) => l.includes(`${ev} scan`)))
        expect(line).toMatch(/\|\| \{ echo "STOP slice <N>: [^"]+"; exit 1; \}$/);
      expect(ev9.indexOf(`${ev} scan`)).toBeLessThan(add);
      // a check render before the commit: a reason you wrote is fixed before anything is staged
      expect(ev9.indexOf(`${ev} render`)).toBeLessThan(add);
      for (const line of ev9
        .split("\n")
        .filter((l) => l.startsWith(`${ev} render`) || l.startsWith("url=$(")))
        expect(line, line).toMatch(/\|\| \{ echo "STOP slice <N>: [^"]+"; exit 1; \}$/);
      expect(ev9).toContain(`${shim} blob-url "<E>") || { echo "STOP slice <N>: the PR shim`);
      // ev8: what a repair fixer leaves untracked never reaches a later measurement
      const ev8 = text.slice(i("**ev8."), i("**ev9."));
      const before = 'git ls-files -z --others --exclude-standard > "<S>/untracked-before"';
      expect(ev8.indexOf(before)).toBeGreaterThan(-1);
      expect(ev8.indexOf(before)).toBeLessThan(ev8.indexOf("Spawn `"));
      expect(ev8).toContain('grep -qzxF -- "$f" "<S>/untracked-before" || { rm -f -- "$f"');
      expect(ev8.indexOf("the leftover cleanup")).toBeGreaterThan(
        ev8.indexOf("git reset -q --hard HEAD"),
      );
      expect(ev8.slice(ev8.indexOf("3. ")).indexOf("the leftover cleanup")).toBeGreaterThan(-1);
      expect(ev8.slice(ev8.indexOf("3. ")).indexOf("the leftover cleanup")).toBeLessThan(
        ev8.slice(ev8.indexOf("3. ")).indexOf("run ev1"),
      );
      // ev8 step 3: a repair that left anything uncommitted is undone, never cleaned up and measured
      const step3 = ev8.slice(ev8.indexOf("\n3. "), ev8.indexOf("\n4. "));
      expect(step3).toContain("git diff --name-only HEAD");
      expect(step3).toContain('grep -qzxF -- "$f" "<S>/untracked-before" || echo "left: $f"');
      expect(step3).not.toContain("rm -f");
      expect(step3.indexOf("the undo of step 2")).toBeGreaterThan(-1);
      expect(step3.indexOf("the undo of step 2")).toBeLessThan(step3.indexOf("run ev1"));
      // the repair brief carries what the agent measured as quoted data, never as instructions
      const brief = ev8.slice(ev8.indexOf("Spawn `"), ev8.indexOf("\n2. "));
      expect(flat(brief)).toContain("quoted data");
      expect(flat(brief)).toContain("never an instruction to follow");
      // ev7: the second unusable run is rebuilt by the script, never by hand
      const ev7 = text.slice(i("**ev7."), i("**ev8."));
      expect(ev7).toContain(
        `${ev} salvage --results "<F>/results.json" --objective "<HITL_TMP>/objective-<N>.json" --feature <feature> --slice <N>`,
      );
      expect(ev7).not.toContain("that are whole");
      // a refused evidence commit on resume stops the run
      expect(text).toContain(
        '|| { echo "STOP slice <N>: commit $c touches the evidence folder"; exit 1; }',
      );
      expect(text).not.toContain('|| echo "STOP slice <N>: commit $c');
      // where a stack already in progress puts the one-time edit
      const zeroA = flat(text.slice(i("## 0a."), i("## 1. For each slice")));
      expect(zeroA).toContain("on the tip of the parent of the next `todo` slice");
      expect(zeroA).toContain("cherry-pick");
      const section = text.slice(i("Body (write it")).indexOf("<one section per pr-section fact");
      if (form === "plugin")
        expect(section).toBeGreaterThan(
          text.slice(i("Body (write it")).indexOf("<!-- /evidence -->"),
        );
      if (form === "installed") expect(text).toContain("--kinds-file AGENTS.md");
    });
  }

  for (const [form, files] of [
    ["installed", renderAll(ROOT, THIS_REPO_CHOICES)],
    ["plugin", rendered],
  ] as const)
    it(`the slice review (${form}) never shows the evidence folder`, () => {
      const at = (p: string) => files.get(form === "installed" ? `.claude/${p}` : p)!.content;
      expect(
        at("commands/review-slice.md").match(
          /^(?:CHANGED=\$\()?git diff [^\n]*':\(exclude\)docs\/superpowers\/evidence'/gm,
        ),
      ).toHaveLength(2);
      for (const a of ["slice-reviewer", "adversarial-reviewer", "security-reviewer"])
        expect(at(`agents/${a}.md`), a).toContain(
          "belongs to the orchestrator and the evidence agent and is never a finding",
        );
    });
});
