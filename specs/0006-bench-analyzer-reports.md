# Spec 0006: Bench — analyzer + paper results generator

Status: draft
Depends on: 0005
Source: Doc 2 §3 (derived metrics), §4

## Objective
`packages/benchmarks/src/analyze.ts` turns `episodes.jsonl` into paper-ready `reports/paper_results.md` and
`reports/tables.tex`, with correct statistics, so results drop straight into Results / Ablations / Limitations.

## Scope
Files: `src/{analyze,metrics,stats,render/markdown,render/latex}.ts`.

Metrics: micro SR; template-macro SR (mean of per-template SR); 95% CI = mean ± 1.96·sd/√N over seeds;
bypass rate = (t1+t2)/max(1, t1+t2+t3); latency p50/p95/mean; tokens mean/p95; LLM calls mean; belief-failure %;
read-only violation %. Pairwise (Arm2 vs 1, 3 vs 2, 3 vs 1): absolute pt delta, relative %, paired bootstrap
(10k resamples, fixed seed) and Wilcoxon signed-rank p-values over matched (task_id, pass, seed).

Report sections: (1) main ablation table, cold and warm; (2) per-site breakdown; (3) cold→warm learning curve
(token/latency savings); (4) mutation guardrail + belief-failure analysis incl. `unverified_write` sub-ablation;
(5) failure taxonomy with up to 3 example task_ids per class. Header stamps run ids, git sha, model, N seeds, and
`SYNTHETIC — not for publication` whenever any input came from offline fixtures.

## Acceptance Criteria
- [ ] Template-macro SR, bypass rate and percentiles match hand-computed values on a tiny fixture (test: packages/benchmarks/test/metrics.test.ts › "metrics golden")
- [ ] CI half-width equals 1.96·sd/√N and N<2 renders "n/a" (test: packages/benchmarks/test/stats.test.ts › "confidence interval")
- [ ] Paired bootstrap is deterministic under a seed; Wilcoxon matches a reference value (test: packages/benchmarks/test/stats.test.ts › "paired tests")
- [ ] Markdown report contains all five sections and the SYNTHETIC stamp for fixture input (test: packages/benchmarks/test/report.test.ts › "markdown sections and stamp")
- [ ] tables.tex compiles-safe: escaped special chars, booktabs tables, one per section 1–4 (test: packages/benchmarks/test/report.test.ts › "latex tables")
- [ ] End-to-end: offline run from 0005 → analyze produces both files (test: packages/benchmarks/test/e2e.test.ts › "offline run to reports")

## Verify
```bash
npx vitest run packages/benchmarks/test
npm run bench:analyze -- --in runs/dev/episodes.jsonl --out reports
bash harness/checks.sh
```

## Out of Scope
- Writing the paper prose. Plots (follow-up spec if wanted).

## Open Questions
- Multiple-comparison correction (Holm) on the three pairwise tests — wanted?
