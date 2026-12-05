# Spec NNNN: <Feature title>

Status: draft
Depends on: <spec numbers or "none">
Source: <user request / doc section this traces to>

## Objective
<What and why, 2–5 lines. Who uses it, what success looks like.>

## Scope
<Files/modules created or changed. Public interfaces (types, function signatures) as code blocks.>

## Acceptance Criteria
<!-- Every item names the test that fails before and passes after. Format: (test: <path> › "<test name>") -->
- [ ] <criterion> (test: packages/<pkg>/test/<file>.test.ts › "<name>")

## Verify
```bash
npx vitest run packages/<pkg>/test/<file>.test.ts
bash harness/checks.sh
```

## Out of Scope
- <explicitly not built here>

## Open Questions
- <anything needing a human decision; "none" if none>
