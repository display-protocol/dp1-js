# AGENTS.md - dp1-js

Top-level repo contract for coding agents. `CLAUDE.md` is a thin shim importing this file; edit `AGENTS.md`, not `CLAUDE.md`.

## Purpose

This repository is the **JavaScript SDK for [DP-1](https://github.com/display-protocol/dp1)** — running on Node.js 22+, web browsers, and Cloudflare Workers from one package — rewritten from `dp1-go` while keeping the repo structure, test intent, and module boundaries aligned with the Go implementation.

**Non-goals:** Implementing a full player, renderer, or license server. This library supplies parsing, validation, canonicalization, signing primitives, and merge helpers consistent with DP-1.

## Coding defaults

- Prefer the simplest change that preserves correctness and debuggability.
- Avoid silent failure paths; errors should be explicit and actionable.
- Treat tests, docs, and workflows as part of the same change.
- Keep dependencies minimal and avoid Node built-ins so the same build runs unchanged on Node, browsers, and Cloudflare Workers.

## Repo rules

- Preserve the Go-style layout when adding modules.
- **No runtime schema compilation:** Validation must not compile schemas at runtime (`new Function` / `eval`), which edge runtimes forbid. `src/schema/*.json` stays the source of truth; `scripts/generate-validators.mjs` precompiles it into `src/validate/generated/` (a build artifact — regenerate, never hand-edit) and owns the derived `-unsigned` variants.
- Keep `README.md` and GitHub workflow files in sync with the JS API.
- Keep validation and canonicalization semantics stable once public.
- Add tests for behavior changes, especially around canonicalization, parsing, and signature handling.

## Verification

Before considering work complete:

```bash
npm run lint
npm run type-check
npm test
```

If a change touches signing or canonicalization, add regression tests for the exact payload shape and hash behavior.

Use `npm run build` when distribution output or packaging changes.

## Portable operating model

Default sequence:

`spec → design → tasks → tests → implementation → verification → review → merge`

For small, low-risk fixes the sequence can compress, but work stays scoped, verified, and traceable.

## Issues and PRs

- Before starting work on an issue, check it for linked PRs, branches, or an assignee. If someone is already on it, coordinate there instead of opening a duplicate.
- When opening a PR, link the tracking issue in the description (`Closes #N`). If there is no issue, say so in the PR body.

## Definition of done

A task is complete only when:

1. The requested change is implemented.
2. Relevant tests were added or updated, or an explicit reason is given when none were appropriate.
3. Verification passes cleanly (lint, typecheck, tests).
4. Docs are updated if user-facing API or agent workflow expectations changed.
5. The branch is merge-ready without hidden follow-up work.
