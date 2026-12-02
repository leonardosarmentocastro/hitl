# Developing hitl

## TL;DR

- `pnpm install`, then `pnpm test` and `pnpm format:check` before every PR.
- This repository's own workflow files are rendered from `templates/`; a drift test keeps them equal.
- The drawings under `.github/art/` are written by the scripts beside them.
- The manifest refresh and the release process are in `AGENTS.md`.

## The three commands

```bash
pnpm install
pnpm test           # script tests + drift test
pnpm format:check
```

## The drift rule

This repository's own `.claude/`, `.hitl/HITL.md` and `scripts/hitl/` are rendered from
`templates/`, and `pnpm test` fails if they drift apart. Edit the template and its copy
together.

## The drawings

`.github/art/logo.svg` and `.github/art/how-it-works.svg` are written by `logo.mjs` and
`how-it-works.mjs` in the same folder. Edit the script, run it (`node .github/art/logo.mjs`),
and commit script and SVG together; the look is checked by eye, and a test checks that each
script reproduces its committed SVG.

## Manifest and releases

Refreshing the install manifest, re-rendering the plugin's no-install files and how releases
work are in [AGENTS.md](../AGENTS.md).

[Back to the README](../README.md)
