# Contract

goal: Implement kernelflow and its WebArena-Verified evaluation pipeline, one spec at a time, from specs/INDEX.md.
output: Code + tests for the active spec, the spec's checkboxes ticked and Status set to done, one commit per unit.

active_spec: the lowest-numbered spec in specs/INDEX.md whose Status is `approved` or `in_progress`.
If none is `approved`/`in_progress`, there is no work: stop and ask the human to approve a spec.
unit id = the spec number (e.g. `unit 0001: ...`). One spec = one unit; a large spec may be split into sub-units `0001a`, `0001b`.

spec workflow (spec-driven development):
1. Never write production code that no approved spec covers.
2. New feature or scope change -> copy specs/_TEMPLATE.md to the next number, append its row at the bottom of specs/INDEX.md, Status: draft, then stop for human approval.
3. Only a human moves a spec from `draft` to `approved`.
4. Agent moves `approved` -> `in_progress` when starting, and -> `done` only when every criterion is `[x]` and checks are green.
5. Specs are append-only: never renumber, reorder, or delete. Edit a spec's body only to tick boxes, set Status, or record answers to its Open Questions; changes in scope need a new spec.

scope:
- packages/**
- specs/**
- docs/**
- reports/**
- README.md
- harness/PROGRESS.md, harness/HARNESS-LOG.md, harness/PROPOSALS.md, AGENTS.md

never:
- harness/walls.json, harness/hooks/**, harness/IMPROVE.md, harness/traces/**, harness/status.json, .claude/settings.json
- .env*, any real API key in code, fixtures or traces
- live Kernel / WebArena / LLM calls from tests

done_when:
- [ ] Every acceptance criterion of the active spec is `[x]`; each named test failed before and passes after (test: named in the spec)
- [ ] specs/INDEX.md and the spec file both show `done` (test: node scripts/check-specs.mjs)
- [ ] Full suite green (test: harness/checks.sh)

Each task-specific test above must fail before the change and pass after it (`harness/checks.sh` must already pass before starting).

tools:
- `bash harness/checks.sh` — all gates (test, typecheck, spec lint, build)
- `npx vitest run <path>` — one test file
- `node scripts/check-specs.mjs` — spec gate only
- `npm run build` — tsc per workspace

retry_cap: 2
budget_minutes: 30
budget_tokens: 100000
escalation: repo owner (human in this Claude Code session)
