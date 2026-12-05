# Spec 0005: Bench — WebArena-Verified runner, 3-arm ablation, telemetry

Status: draft
Depends on: 0003 (0004 optional)
Source: Doc 2 §1–§3

## Objective
A reproducible harness in `packages/benchmarks` that runs kernelflow on WebArena-Verified (812 tasks; 258-task hard
subset), across three arms and cold/warm passes, with N ≥ 3 seeds, writing one validated JSONL record per episode.
Must run fully offline on fixtures in CI and wire real Kernel + webarena-verified hooks for live runs.

## Scope
Files: `packages/benchmarks/src/{config,arms,runner,agentLoop,episodeSchema,webarenaBridge,fixtures}.ts`, `src/cli.ts`.

Arms (config flags on the router, nothing else differs):
| arm | tier1 | tier2 | tier3 | guardrails |
|---|---|---|---|---|
| `tier3_only` | off | off | on | on |
| `tier2_3_traj` | off | on | on | on |
| `tier1_2_3_full` | on | on | on | on (+ sub-ablation `unverified_write`) |

Protocol: pass `cold` = empty EndpointRegistry + TrajectoryStore; pass `warm` = learned stores, **fresh env state**.
Env reset between every episode (bridge `reset(site)`); per-run isolated `dataDir`. Fixed model, temp 0, step cap 35,
identical prompts across arms. Seeds `--seeds 0,1,2`.

Episode record (Zod `EpisodeSchema`, one line in `runs/<run_id>/episodes.jsonl`):
`task_id, template_id, site (shopping|shopping_admin|gitlab|reddit|map|multi), is_hard, pass (cold|warm), arm, seed,
success, steps_total, tier1_calls, tier2_calls, tier3_calls, fallback_recoveries, wall_time_ms, llm_time_ms,
browser_net_time_ms, llm_calls, prompt_tokens, completion_tokens, total_tokens, mutation_attempts,
mutations_blocked_readonly, mutations_previewed_dryrun, mutations_verified_ok, belief_failure, failure_class?
(auth_401|schema_drift|stale_ref|max_steps|evaluator_mismatch|other)`, plus `mutation_variant?` (enforce_verified|unverified_write).

Bridge: `webarenaBridge.ts` shells out to the Python `webarena-verified` package for task loading, env reset and
evaluation (exact CLI verified at implementation time). Offline mode uses `fixtures/` (≈12 tasks across all sites, a stub
evaluator, and the core fixture app) — no network, no API keys.

## Acceptance Criteria
- [ ] EpisodeSchema rejects records missing any required field (test: packages/benchmarks/test/episodeSchema.test.ts › "schema strictness")
- [ ] Arm configs differ only in tier/guardrail flags; model, temp, step cap, prompts identical (test: packages/benchmarks/test/arms.test.ts › "arms are controlled")
- [ ] Offline run (fixtures × 3 arms × cold+warm × 3 seeds) writes the exact expected number of valid lines (test: packages/benchmarks/test/runner.test.ts › "offline full matrix")
- [ ] Cold pass starts with empty stores; warm pass reuses them but env is reset before every episode (test: packages/benchmarks/test/runner.test.ts › "cold warm isolation")
- [ ] belief_failure is true iff agent claimed success and evaluator returned false (test: packages/benchmarks/test/runner.test.ts › "belief failure definition")
- [ ] Step cap stops an episode with failure_class max_steps (test: packages/benchmarks/test/agentLoop.test.ts › "step cap")
- [ ] Live mode refuses to start without KERNEL_API_KEY, a model id, and a reachable bridge, with a clear message (test: packages/benchmarks/test/runner.test.ts › "live preflight")

## Verify
```bash
npx vitest run packages/benchmarks/test
npm run bench -- --offline --arms all --passes cold,warm --seeds 0,1,2 --out runs/dev
bash harness/checks.sh
```

## Out of Scope
- Running the live benchmark (human-triggered; costs money). Statistics and reports (0006).

## Open Questions
- Confirm webarena-verified's current CLI/Python entrypoints and the docker stack we will reset against.
- Live-run budget cap (tokens/$) per arm.
