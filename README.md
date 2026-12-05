# kernelflow

Open-source TypeScript SDK, MCP server, and CLI built on top of [Kernel](https://onkernel.com) (`@onkernel/sdk`) that replaces ~85–90% of repetitive browser-agent UI work with a **3-tier execution router** and a **guardrailed mutation engine**.

## Architecture

| Tier | Mechanism | When Used |
|------|-----------|-----------|
| **Tier 1** (`tier1_api_fetch`) | In-page `fetch()` replay of captured JSON/GraphQL endpoints | Repeat reads (keeps HttpOnly cookies, TLS fingerprint, proxy IP; zero UI clicks) |
| **Tier 2** (`tier2_trajectory`) | Deterministic replay of cached UI action sequences with per-step assertions | Multi-step UI flows without a clean single endpoint |
| **Tier 3** (`tier3_semantic_ui`) | Pruned `@eN` AX snapshots + `+ / - / ~` delta diffs with stale-ref recovery | First-time discovery or fallback after Tier 1/2 drift |

Every state change passes through `MutationGate`:
- `read_only` subtasks abort `POST`/`PUT`/`PATCH`/`DELETE` and GraphQL mutations before dispatch.
- `dry_run` returns a structured `payloadDiff` and risk classification (`low` / `medium` / `high`) with zero server mutations.
- `enforce` evaluates policy (`allowDomains`, `denyMethods`, `denyFields`, `requireApprovalAbove`), holds high-risk writes for hash-bound HITL approval (15m TTL), verifies post-assertions, and appends a redacted JSONL audit entry.

## Quickstart

```bash
npm install
npm run build
npm test
```

### CLI

```bash
kernelflow profile create --profile main --kernel-profile my-kernel-profile
kernelflow endpoints list --profile main
kernelflow mutate --subtask sub-1 --intent "update item" --payload payload.json --dry-run
kernelflow audit tail --profile main
kernelflow bench --suite webarena-verified --dry-run
```

### MCP Server

Run over stdio (default) or localhost streamable HTTP:

```bash
node packages/mcp-server/dist/index.js
node packages/mcp-server/dist/index.js --http --port 3000
```

Tools exposed: `spawn_subtask`, `query`, `mutate`, `observe`, `approve_mutation`, `close_subtask`.

## Verification

```bash
bash harness/checks.sh
```

See [docs/KERNEL_PITCH.md](docs/KERNEL_PITCH.md) for the Kernel architecture pitch and [specs/INDEX.md](specs/INDEX.md) for the spec-driven roadmap.
