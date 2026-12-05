# Spec 0003: M3 — Tier 2 trajectories + safe mutation engine

Status: done
Depends on: 0002
Source: Doc 1 §2 (router/trajectoryStore, fallbackHealer, mutation/*), §3 mutate, §4 Milestone 3

## Objective
Cache successful UI action sequences as replayable trajectories (Tier 2), add bounded self-healing escalation, and
make every state change pass through a gate: `read_only` blocks, `dry_run` previews a payload diff with zero server
mutation, `enforce` checks policy, commits, verifies, and audits.

## Scope
Files: `router/{trajectoryStore,fallbackHealer}.ts`, router Tier 2 slot, `mutation/{mutationGate,diffPreview,policyEngine,auditLogger}.ts`, `client.ts` (`mutate`, `approveMutation`).

```ts
export type MutationMode = "dry_run" | "enforce";
export type MutationStatus = "previewed" | "held_for_approval" | "committed" | "blocked" | "failed";
export interface MutationPreview { method: string; url: string; payloadDiff: FieldDiff[]; riskLevel: "low" | "medium" | "high"; }
export interface Policy { allowDomains?: string[]; denyMethods?: string[]; denyFields?: string[]; requireApprovalAbove?: "low" | "medium"; }
mutate(i: { subtaskId: string; intent: string; payload: unknown; mode: MutationMode; policy?: Policy;
  postAssertion?: { status?: number; stateQuery?: string; expect?: unknown } }):
  Promise<{ status: MutationStatus; preview: MutationPreview; auditId?: string; verified?: boolean }>;
```
- Trajectory = ordered actions + per-step assertions keyed by (site, intent template); replay aborts on first failed assertion → Tier 3.
- FallbackHealer: max 2 escalations per query, never loops (tier order 1→2→3 only).
- Risk: DELETE or field in `denyFields` → high; PUT/PATCH on price/role/permission/email-like fields → medium; else low.
- Audit: append-only `<dataDir>/<profileId>/audit.jsonl`, one Zod-validated line per attempt (any status), payload values for denied/secret-looking fields redacted.

## Acceptance Criteria
- [x] Recorded trajectory replays deterministically and aborts to Tier 3 on assertion failure (test: packages/core/test/trajectoryStore.test.ts › "replay and abort on drift")
- [x] Healer escalates at most twice and never revisits a tier (test: packages/core/test/fallbackHealer.test.ts › "bounded escalation")
- [x] read_only subtask: POST/PATCH/DELETE return status blocked and nothing reaches the server (test: packages/core/test/mutation.int.test.ts › "read_only blocks writes")
- [x] dry_run returns payloadDiff, status previewed, and the fixture server sees zero mutations (test: packages/core/test/mutation.int.test.ts › "dry_run previews without mutating")
- [x] enforce commits, verifies post-assertion, and writes one audit line (test: packages/core/test/mutation.int.test.ts › "enforce commits verifies and audits")
- [x] Failed post-assertion yields status failed and verified false, never committed (test: packages/core/test/mutation.int.test.ts › "post-assertion failure is not success")
- [x] High-risk mutation with requireApprovalAbove is held_for_approval until approveMutation (test: packages/core/test/policyEngine.test.ts › "hitl hold and approve")
- [x] Risk classifier matches the rules above (test: packages/core/test/diffPreview.test.ts › "risk classification")

## Verify
```bash
npx vitest run packages/core/test
bash harness/checks.sh
```

## Out of Scope
- MCP/CLI exposure (0004). UI-only mutations without an observable network request are committed via verified UI action only — no preview diff beyond form field values.

## Open Questions
- Should approvals expire (TTL) and be bound to the exact payload hash? Proposal: yes, 15 min, hash-bound.
  - Resolved (2026-12-05): adopted proposal — 15-minute TTL, SHA-256 payload-hash bound.
