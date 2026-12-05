# kernelflow × Kernel — Architecture Pitch

## The Bottleneck in Cloud Browser Agents

Cloud browser infrastructure like **Kernel** solves the hard VM layer: persistent profiles, stealth/anti-bot, residential proxies, fast cold starts, and colocated `playwright.execute`.

Even with fast VMs, standard browser agents remain slow and expensive because they drive every repeat task through full DOM/screenshot LLM loops:
- **10–40 LLM turns** per workflow
- **High token overhead** from raw DOM/AX trees and screenshots
- **Fragile mutations** where an unguarded click or POST mutates production state without a diff, policy check, or audit trail

## What kernelflow Adds on Top of Kernel

`kernelflow` is a thin TypeScript runtime, MCP server, and CLI that sits directly on `@onkernel/sdk`:

1. **In-page `fetch()` Promotion (Tier 1)**
   - `NetworkTap` passively captures JSON/GraphQL exchanges on Kernel sessions (redacting `authorization`, `cookie`, `set-cookie`, `x-csrf-*`).
   - `EndpointRegistry` normalizes dynamic IDs (`/items/123` → `/items/{id}`), infers response schemas, and replays repeat intents via `fetch()` **inside the Kernel browser page** — preserving HttpOnly cookies, TLS fingerprint, and Kernel proxy IP with zero UI clicks.
2. **Compiled Trajectories + Bounded Escalation (Tier 2)**
   - `TrajectoryStore` caches verified UI action sequences with per-step assertions; `FallbackHealer` enforces monotonic `Tier 1 → Tier 2 → Tier 3` escalation (max 2 escalations, no loops).
3. **Pruned `@eN` Snapshots + Delta Diffs (Tier 3)**
   - Drops non-interactive DOM noise, stores full trees out-of-context in `ArtifactStore`, sends `+ / - / ~` deltas, blocks images/fonts/media/ads by default, and recovers stale `@eN` refs automatically once.
4. **Safe Mutation Engine**
   - `read_only` subtasks block mutating HTTP methods and GraphQL mutations before dispatch.
   - `dry_run` computes field diffs and risk levels (`low`/`medium`/`high`) with zero server writes.
   - `enforce` checks domain/method/field policy, holds high-risk writes for 15-minute SHA-256 hash-bound HITL approval, verifies post-assertions, and writes a redacted append-only `audit.jsonl`.
5. **Single-Flight Auth Refresh (`AuthMutex`)**
   - Concurrent `401` responses across parallel subtask tabs on one Kernel profile coalesce into one refresh instead of a thundering herd.

## Why This Matters for Kernel

- **Higher task throughput per Kernel browser VM**: agents finish warm workflows in 1–2 calls instead of 20+ UI turns.
- **Safer enterprise adoption**: teams can give agents persistent Kernel profiles with `read_only` defaults, `dry_run` previews, HITL approvals, and JSONL audit trails.
- **Reproducible proof**: `packages/benchmarks` (Specs 0005–0006) runs a 3-arm ablation (Tier 3 only vs Tier 2+3 vs Tier 1+2+3) on WebArena-Verified to measure token, latency, and step savings directly.
