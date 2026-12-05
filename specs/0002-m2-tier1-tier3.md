# Spec 0002: M2 — Tier 1 in-page fetch() promoter, Tier 3 pruned/delta snapshots

Status: done
Depends on: 0001
Source: Doc 1 §2 (network/endpointRegistry, snapshot/, router/threeTierRouter), §3 query/observeAndAct, §4 Milestone 2

## Objective
Make the second time an agent asks for the same data cost zero UI clicks: promote captured endpoints into a
registry with inferred Zod schemas and replay them via `fetch()` **inside the page** (keeps HttpOnly cookies, TLS
fingerprint, proxy IP). When replay fails, fall back to a compact Tier 3 snapshot the LLM can act on.

## Scope
Files: `network/endpointRegistry.ts`, `snapshot/{axSnapshot,deltaDiff,artifactStore}.ts`, `router/threeTierRouter.ts`
(Tier 1 + Tier 3 only; Tier 2 slot is a no-op until 0003), `client.ts` (`query`, `observeAndAct`), test fixture app.

```ts
export interface EndpointEntry { key: string /* METHOD urlTemplate [gqlOp] */; intentTags: string[];
  schema: JsonSchemaLike; samples: number; lastOkAt: number; failures: number; }
export interface Snapshot { handle: string; refs: Record<`@e${number}`, RefTarget>; text: string; tokensEst: number; }
export interface Delta { added: string[]; removed: string[]; changed: string[]; }   // rendered as +/-/~ lines
query(i: { subtaskId: string; intent: string; params?: Record<string, unknown>; schema?: ZodTypeAny }):
  Promise<{ data: unknown; tier: ExecutionTier; fallbackReason?: string }>;
observeAndAct(i: { subtaskId: string; goal?: string; action?: UiAction }): Promise<Snapshot | Delta>;
```
- Registry persists to `<dataDir>/<profileId>/endpoints.json` (JSON file; SQLite deferred).
- Fallback to Tier 3 on 401/403/422/5xx, network error, or schema mismatch; 401 goes through AuthMutex once first.
- Resource blocking: images/fonts/media/known ad hosts aborted unless `visual: true`.
- Snapshots keep only interactive + labelled nodes; full snapshot stored out-of-context in ArtifactStore, the
  agent sees a handle + pruned text. Stale `@eN` (SPA re-render) → re-snapshot and re-resolve once, then error.

## Acceptance Criteria
- [x] First query on the fixture app goes Tier 3; the second identical intent replays via in-page fetch with zero UI actions (test: packages/core/test/router.int.test.ts › "second query replays via tier1")
- [x] Endpoint returning 403 falls back to Tier 3 and records fallbackReason (test: packages/core/test/router.int.test.ts › "403 falls back to tier3")
- [x] Response that violates the inferred schema falls back and increments failures (test: packages/core/test/endpointRegistry.test.ts › "schema mismatch triggers fallback")
- [x] Registry round-trips to disk and is scoped per profileId (test: packages/core/test/endpointRegistry.test.ts › "persists per profile")
- [x] Pruned snapshot drops non-interactive nodes and assigns stable @eN refs (test: packages/core/test/axSnapshot.test.ts › "prunes and assigns refs")
- [x] Delta diff reports +added, -removed, ~changed lines (test: packages/core/test/deltaDiff.test.ts › "tree delta")
- [x] Stale ref re-snapshots once and resolves, or throws StaleRefError (test: packages/core/test/axSnapshot.test.ts › "stale ref recovery")
- [x] Images/fonts/media are blocked by default and allowed with visual:true (test: packages/core/test/router.int.test.ts › "resource blocking")

## Verify
```bash
npx vitest run packages/core/test
bash harness/checks.sh
```

## Out of Scope
- Tier 2 trajectories, mutation gating (0003). Intent-to-endpoint matching via LLM (keyword/tag match only here).

## Open Questions
- Intent matching: is exact tag/keyword match acceptable for v1, or do we need embedding similarity?
  - Resolved (2026-12-05): exact/keyword tag match for v1 (per Out of Scope: "keyword/tag match only here").
