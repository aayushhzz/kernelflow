# Spec 0000: Project spec — kernelflow + WebArena-Verified evaluation

Status: draft
Depends on: none
Source: user hand-off Documents 1 and 2 (2026-12-05)

## Objective
Build **kernelflow**, an open-source TypeScript SDK + MCP server + CLI on top of Kernel (`@onkernel/sdk`) that
replaces ~85–90% of browser-agent UI work with a 3-tier router: Tier 1 in-page `fetch()` replay of captured
JSON/GraphQL endpoints, Tier 2 compiled trajectory replay, Tier 3 pruned `@eN` AX snapshots + delta diffs.
Mutations are guardrailed (`read_only`, `dry_run` diffs, policy gates, JSONL audit, post-action verification).
It is **not** a browser VM and not a 100% UI replacement.

Then build `packages/benchmarks`: a reproducible WebArena-Verified harness (812 tasks + 258 hard subset) running a
3-arm ablation (Tier 3 only / Tier 2+3 / Tier 1+2+3) over cold and warm passes, writing `episodes.jsonl`, and an
analyzer that emits `reports/paper_results.md` and `reports/tables.tex`.

Success = every spec 0001–0006 `done`, `bash harness/checks.sh` green offline (no `KERNEL_API_KEY`, no WebArena),
and documented commands for live runs.

### Assumptions (confirm or correct at HITL review)
1. **npm workspaces**, not pnpm (pnpm is not installed; doc allows either).
2. **Node ≥ 20, ESM, TypeScript strict, vitest.** No other test framework.
3. **Two non-Kernel providers.** `MockProvider` (pure in-memory page/network simulation, no browser) for unit tests;
   `LocalCdpProvider` (playwright-core + local Chromium) for integration tests, auto-skipped when no browser is found.
4. **WebArena-Verified is Python.** The TS harness calls its evaluator/reset via a subprocess bridge; offline CI uses a
   fixture task set + stub evaluator.
5. **Agent backbone** for benchmarks is a Claude model via `@anthropic-ai/sdk`, temperature 0, pinned in config.
6. **Synthetic results are labelled.** Reports generated from fixture episodes are stamped `SYNTHETIC — not for publication`.
   Paper numbers come only from live runs.
7. Kernel SDK method names (`browsers.create`, `browsers.playwright.execute`, profile options) are **unverified** and are
   checked against current Kernel docs at the start of spec 0001.

## Scope
```
packages/core        # runtime/, network/, snapshot/, router/, mutation/  (specs 0001–0003)
packages/mcp-server  # MCP stdio/HTTP server                               (spec 0004)
packages/cli         # profile setup, dry-run inspection, bench entry      (spec 0004)
packages/benchmarks  # runner, arms, telemetry, analyzer                    (specs 0005–0006)
docs/KERNEL_PITCH.md, README.md                                            (spec 0004)
specs/               # this directory — append-only
harness/             # agent harness (contract, gates, walls, traces)
```

Commands:
```bash
npm install
npm test                 # vitest run (all packages + scripts)
npm run typecheck        # tsc --noEmit over all packages
npm run lint:specs       # spec gate
npm run build            # tsc per workspace
bash harness/checks.sh   # all gates (what the Stop hook runs)
```

Code style (one example beats paragraphs):
```ts
// packages/core/src/network/normalizer.ts
export function normalizePath(path: string): string {
  return path
    .split("/")
    .map((seg) => (ID_SEGMENT.test(seg) ? "{id}" : seg))
    .join("/");
}
```
- Named exports, no default exports. One module = one job. Zod schemas at every trust boundary
  (MCP input, endpoint responses, episodes.jsonl). No `any` in public types.
- Errors are typed (`class KernelFlowError extends Error { code: ... }`), never swallowed.

Testing strategy: unit tests next to each package in `packages/<pkg>/test/*.test.ts`; integration tests named
`*.int.test.ts` use `LocalCdpProvider` and a local fixture web app (`packages/core/test/fixtures/app.ts`, node:http).
Every acceptance criterion names one test. No live network in CI.

## Acceptance Criteria
- [ ] Spec gate enforces numbering, INDEX sync, and named tests (test: scripts/check-specs.test.ts › "check-specs")
- [ ] Specs 0001–0006 are all `done` and `bash harness/checks.sh` is green offline (test: harness/checks.sh)

## Verify
```bash
npm run lint:specs && bash harness/checks.sh
```

## Out of Scope
- Building or hosting a browser VM; Kernel provides that.
- Running the live 812-task benchmark in CI (cost); CI runs fixtures only.
- Publishing to npm (irreversible — human only).

## Open Questions
- Q1: Integration tests — OK to require a local Chromium (`npx playwright install chromium`), or must CI be browser-free?
- Q2: Benchmark backbone model and budget for live runs (default proposal: `claude-sonnet-5-5`, temp 0, 35-step cap).
- Q3: Is a Kernel API key + WebArena-Verified docker stack available for live runs, and when?
- Q4: License (default proposal: MIT).
