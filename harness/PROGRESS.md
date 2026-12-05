# PROGRESS

One line per entry. Update after every unit. Write here before acting on any decision.

## done
- 2026-12-05 setup: monorepo skeleton, specs 0000–0006 (draft), harness installed, checks.sh green on empty repo.
- 2026-12-05 unit 0001: M1 profiles, subtask pool, auth mutex, network tap, providers (Mock/LocalCdp/Kernel), 17/17 tests green (incl. real Chromium LocalCdpProvider integration + mocked KernelProvider), checks.sh green.

## current
- Waiting for human approval to proceed with spec 0002 (Tier 1 in-page fetch, Tier 3 pruned/delta snapshots).

## decisions
- npm workspaces (pnpm not installed). Node >= 20, ESM, TS strict, vitest.
- Spec gate `scripts/check-specs.mjs` runs as the LINT gate in harness/checks.sh.
- Pinned `@onkernel/sdk@^0.160.0`, `playwright-core@^1.65.2`, `zod@^4.6.7` in `@kernelflow/core`; verified Kernel SDK method signatures in `harness/README-unverified.md`.

## dead_ends
-

## blocked
- Specs 0002–0006 remain draft until human approval.

## last_commit
-

