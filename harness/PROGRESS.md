# PROGRESS

One line per entry. Update after every unit. Write here before acting on any decision.

## done
- 2026-12-05 setup: monorepo skeleton, specs 0000–0006 (draft), harness installed, checks.sh green on empty repo.
- 2026-12-05 unit 0001: M1 profiles, subtask pool, auth mutex, network tap, providers (Mock/LocalCdp/Kernel), 17/17 tests green (incl. real Chromium LocalCdpProvider integration + mocked KernelProvider), checks.sh green.
- 2026-12-05 unit 0002: M2 EndpointRegistry, ArtifactStore, AX pruned/delta snapshots, stale ref recovery, resource blocking, ThreeTierRouter, KernelFlowClient, 25/25 tests green (incl. Chromium integration), checks.sh green.
- 2026-12-05 unit 0003: M3 TrajectoryStore, FallbackHealer, diffPreview, PolicyEngine (15m hash-bound HITL approvals), AuditLogger, MutationGate, client mutate/approveMutation, 33/33 tests green (incl. Chromium integration), checks.sh green.
- 2026-12-05 unit 0004: M4 MCP server (stdio + localhost streamable HTTP, 6 Zod-validated tools), CLI, README.md, docs/KERNEL_PITCH.md, clean-build workspace ordering fix, 38/38 tests green, checks.sh green.

## current
- Waiting for human approval to proceed with spec 0005 (Bench: WebArena-Verified runner, 3-arm ablation, telemetry).

## decisions
- npm workspaces (pnpm not installed). Node >= 20, ESM, TS strict, vitest.
- Spec gate `scripts/check-specs.mjs` runs as the LINT gate in harness/checks.sh.
- Pinned `@onkernel/sdk@^0.160.0`, `playwright-core@^1.65.2`, `zod@^4.6.7` in `@kernelflow/core`; verified Kernel SDK method signatures in `harness/README-unverified.md`.

## dead_ends
-

## blocked
- Specs 0005–0006 remain draft until human approval.

## last_commit
-

