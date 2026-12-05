# Spec 0004: M4 — MCP server, CLI, Kernel pitch docs

Status: done
Depends on: 0003
Source: Doc 1 §2 (mcp-server, cli, docs), §4 Milestone 4

## Objective
Expose kernelflow to any MCP-capable agent and to humans: an MCP server (stdio + streamable HTTP) with six tools,
a CLI for profile setup and dry-run inspection, and the README + `docs/KERNEL_PITCH.md`.

## Scope
Files: `packages/mcp-server/src/{index,tools}.ts`, `packages/cli/src/index.ts`, `README.md`, `docs/KERNEL_PITCH.md`. Dep: `@modelcontextprotocol/sdk`.

MCP tools (Zod input schemas, thin wrappers over `KernelFlowClient`):
`spawn_subtask`, `query`, `mutate`, `observe`, `approve_mutation`, `close_subtask`.

CLI:
```bash
kernelflow profile create --profile <id> --kernel-profile <name>
kernelflow endpoints list --profile <id>
kernelflow mutate --subtask <id> --intent "..." --payload file.json --dry-run
kernelflow audit tail --profile <id>
kernelflow bench ...   # delegates to packages/benchmarks (0005)
```

## Acceptance Criteria
- [x] MCP server lists exactly the six tools with valid input schemas (test: packages/mcp-server/test/server.test.ts › "lists six tools")
- [x] Invalid tool input returns an MCP error, not a crash (test: packages/mcp-server/test/server.test.ts › "rejects invalid input")
- [x] mutate over MCP in dry_run returns the preview; approve_mutation commits a held mutation (test: packages/mcp-server/test/server.test.ts › "mutate dry_run and approve")
- [x] CLI `mutate --dry-run` prints a payload diff and exits 0 against MockProvider (test: packages/cli/test/cli.test.ts › "dry-run prints diff")
- [x] README quickstart commands are executable as written (test: packages/cli/test/readme.test.ts › "readme commands parse")

## Verify
```bash
npx vitest run packages/mcp-server/test packages/cli/test
bash harness/checks.sh
```

## Out of Scope
- Auth on the HTTP transport beyond binding to localhost by default.
- Publishing packages.

## Open Questions
- Should HTTP transport be in v1 or stdio only?
  - Resolved (2026-12-05): both stdio (default) and localhost-bound streamable HTTP (`--http [--port 3000]`) included in v1 per Objective.
