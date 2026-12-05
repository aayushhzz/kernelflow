# Spec 0001: M1 — profiles, subtask pool, auth mutex, network tap

Status: done
Depends on: 0000
Source: Doc 1 §2 (runtime/, network/), §3 openProfile/spawnSubtask/closeSubtask, §4 Milestone 1

## Objective
Give kernelflow a provider-agnostic browser runtime: long-lived profiles, isolated subtask tabs with a capability
scope, a per-profile single-flight auth refresh lock, and passive capture of JSON/GraphQL traffic with normalized
endpoint keys. Everything later (tiers, mutations, benchmarks) builds on these contracts.

## Scope
Files: `packages/core/src/types.ts`, `runtime/{provider,mockProvider,localCdpProvider,kernelClient,profileManager,subtaskPool,authMutex}.ts`,
`network/{networkTap,normalizer}.ts`, `packages/core/src/index.ts`. Deps added: `zod`, `playwright-core`, `@onkernel/sdk`.

```ts
export type SubtaskMode = "read_only" | "mutate_gated";
export type ExecutionTier = "tier1_api_fetch" | "tier2_trajectory" | "tier3_semantic_ui";

export interface BrowserProvider {            // Mock, LocalCdp, Kernel all implement this
  openSession(opts: { profileName: string; proxyCountry?: string; timeoutMinutes?: number }): Promise<SessionHandle>;
  newPage(session: SessionHandle): Promise<PageHandle>;
  closeSession(session: SessionHandle, opts: { saveChanges: boolean }): Promise<void>;
}
export class AuthMutex { run<T>(profileId: string, refresh: () => Promise<T>): Promise<T>; } // single-flight
export function normalizePath(path: string): string;            // /items/123 -> /items/{id}
export function graphqlOperation(body: unknown): string | null; // operationName or first op in query
export interface CapturedExchange { method: string; urlTemplate: string; gqlOperation: string | null;
  status: number; requestBody: unknown; responseJson: unknown; ts: number; }
```
- `KernelProvider` wraps `@onkernel/sdk`; method names verified against current Kernel docs first and recorded in
  `harness/README-unverified.md`. `KernelProvider` is selected only when `KERNEL_API_KEY` is set.
- `read_only` subtasks abort POST/PUT/PATCH/DELETE and GraphQL `mutation` requests **before dispatch**.
- NetworkTap records only `application/json` / `+json` / GraphQL responses; never records request headers named
  `authorization`, `cookie`, `set-cookie`, `x-csrf-*`.

## Acceptance Criteria
- [x] 10 concurrent 401s on one profile trigger exactly one refresh; all callers get its result (test: packages/core/test/authMutex.test.ts › "coalesces concurrent 401 refreshes")
- [x] A failed refresh rejects all waiters and the next call retries a fresh refresh (test: packages/core/test/authMutex.test.ts › "failed refresh does not poison the lock")
- [x] Different profiles refresh independently (test: packages/core/test/authMutex.test.ts › "isolates profiles")
- [x] Numeric IDs, UUIDs and ≥16-char hex/base64 hashes normalize to {id}; words and versions like v2 do not (test: packages/core/test/normalizer.test.ts › "path normalization")
- [x] GraphQL operation name comes from operationName, else from the query document, else null (test: packages/core/test/normalizer.test.ts › "graphql operation extraction")
- [x] NetworkTap captures JSON/GraphQL exchanges, skips images/html, and never stores auth headers (test: packages/core/test/networkTap.test.ts › "captures json only, redacts auth")
- [x] read_only subtask aborts a POST and a GraphQL mutation pre-dispatch; GET passes (test: packages/core/test/subtaskPool.test.ts › "read_only aborts mutating requests")
- [x] openProfile is idempotent per profileId and closeSubtask({flushProfile:true}) saves state once (test: packages/core/test/profileManager.test.ts › "profile lifecycle")

## Verify
```bash
npx vitest run packages/core/test
bash harness/checks.sh
```

## Out of Scope
- Tier routing, endpoint replay, snapshots (0002). Mutation previews/audit (0003).
- Live Kernel calls in CI.

## Open Questions
- Which Kernel SDK version to pin; confirm `playwright.execute` signature and profile `save_changes` semantics in docs.
  - Resolved (2026-12-05): pinned `@onkernel/sdk@^0.160.0`. Verified `browsers.create({ profile: { name, save_changes }, timeout_seconds })`, `browsers.playwright.execute(idOrName, { code, executor?, timeout_sec? })`, `browsers.saveProfile(idOrName, { name })`, `browsers.deleteByID(idOrName)`.
