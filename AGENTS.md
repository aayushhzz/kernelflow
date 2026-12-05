# AGENTS.md

kernelflow: TS SDK + MCP server + CLI over Kernel browsers, plus a WebArena-Verified eval pipeline.
Built spec-first: the spec is the source of truth (`specs/INDEX.md`). Project-wide rules live in `specs/0000-project.md`.

## Harness

### Start here
1. Read `harness/contract.md`, `harness/PROGRESS.md`, then the active spec (see contract). Read only the spec sections you need.
2. At run start, read `harness/IMPROVE.md` and follow it if any trace in `harness/traces/` has a `failure` or `escalate` event.
3. Work only inside the contract scope and the active spec's Scope section.

### Layout
- Architecture + code style + testing: `specs/0000-project.md` | Per-feature: `specs/NNNN-*.md` | Template: `specs/_TEMPLATE.md`
- Harness: `harness/contract.md`, `harness/PROGRESS.md`, `harness/checks.sh`, `harness/walls.json`, `harness/IMPROVE.md`, `harness/traces/`, `harness/HARNESS-LOG.md`, `harness/PROPOSALS.md`

### Spec rules
- New feature = new spec file with the next number + a row appended at the bottom of `specs/INDEX.md`, Status `draft`. Then stop for human approval.
- Never renumber, reorder or delete specs. Only humans set `approved`.
- Write the failing test named in a criterion first, then the code (TDD).

### Never touch
- `.env*`, secrets, `package-lock.json` by hand, `node_modules/`
- `harness/walls.json`, `harness/hooks/**`, `.claude/settings.json`, `harness/IMPROVE.md`, `harness/traces/**`, `harness/status.json`
- `harness/checks.sh` gate lines (add only; never edit or delete)
- `harness/HARNESS-LOG.md` rows (append only)

### Commands
- Run all gates: `bash harness/checks.sh` (after every finished unit; commit after every green unit)
- One test: `npx vitest run <path>` | Spec gate: `npm run lint:specs`

### Stop rules
- Do not edit `harness/walls.json`. Propose changes in `harness/PROPOSALS.md`.
- Do not edit a gate to pass it.
- Stop at the retry cap (2 per unit) or budget (30 minutes or 100000 tokens), or on the same error twice. Write state to `harness/PROGRESS.md`, notify the repo owner, and stop (runner hooks emit `escalate`).
- Irreversible actions require human approval: deploy, delete, migrate, send, publish, force-push.
- Adding a dependency requires approval unless the active spec's Scope names it.
- Commit after each completed unit. Message: `unit <id>: <summary>`.
- Record every decision, dead end, and blocker in `harness/PROGRESS.md`.
- Never declare done unless every `done_when` item is checked and `harness/checks.sh` is green.
