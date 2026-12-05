# Spec index

Append-only. A new feature = a new `NNNN-slug.md` (next number, copied from `_TEMPLATE.md`) + one row appended at the **bottom** of this table.
Never renumber, reorder, or delete rows. Superseded specs get a new spec that says `Supersedes: NNNN`.
Status flow: `draft` → (human approves) `approved` → `in_progress` → `done`. Agents only implement `approved`/`in_progress` specs.
`npm run lint:specs` enforces all of this and runs inside `harness/checks.sh`.

| # | Spec | Status |
|---|------|--------|
| 0000 | [Project spec: kernelflow + WebArena-Verified eval](0000-project.md) | draft |
| 0001 | [M1: profiles, subtask pool, auth mutex, network tap](0001-m1-runtime-auth-network.md) | done |
| 0002 | [M2: Tier 1 in-page fetch, Tier 3 pruned/delta snapshots](0002-m2-tier1-tier3.md) | draft |
| 0003 | [M3: Tier 2 trajectories + mutation guardrails](0003-m3-trajectories-mutations.md) | draft |
| 0004 | [M4: MCP server, CLI, Kernel pitch docs](0004-m4-mcp-cli-docs.md) | draft |
| 0005 | [Bench: WebArena-Verified runner, 3-arm ablation, telemetry](0005-bench-runner-telemetry.md) | draft |
| 0006 | [Bench: analyzer + paper results generator](0006-bench-analyzer-reports.md) | draft |
