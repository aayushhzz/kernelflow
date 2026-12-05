# Unverified runner fields

- Claude Code: `tool_response` key in PostToolUse payload — VERIFIED tolerant: trace.py handles absence (smoke test 2026-12-05).
- Claude Code: `$CLAUDE_PROJECT_DIR` expansion in hook `command` — UNVERIFIED until first real `claude` session in this repo writes a trace.
- Claude Code: `permissions.ask` key — UNVERIFIED (documented key; confirm a prompt appears on `git push`).
- Claude Code: `Tool(specifier)` rule syntax incl. `**` globs — UNVERIFIED for `Edit(**/package.json)`.
- Claude Code: OS-level network sandboxing — UNVERIFIED; only WebFetch domain rules + curl/wget/ssh denies are claimed.
- kernelflow: `@onkernel/sdk` (`^0.160.0`) method names — VERIFIED against installed `.d.mts` (2026-12-05): `client.browsers.create({ profile: { name, save_changes }, timeout_seconds })` -> `{ session_id, cdp_ws_url }`, `client.browsers.playwright.execute(idOrName, { code, executor?, timeout_sec? })` -> `{ success, result?, error? }`, `client.browsers.saveProfile(idOrName, { name })`, `client.browsers.deleteByID(idOrName)`.
- kernelflow: webarena-verified CLI / Python entrypoints — UNVERIFIED; confirm at spec 0005 start.
