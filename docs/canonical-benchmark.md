# Canonical Accuracy Benchmark

This is the single benchmark headline for the repo.

- Source of truth: [`evals/proven-benchmark.json`](../evals/proven-benchmark.json)
- Scorer: [`evals/score-proven-benchmark.ts`](../evals/score-proven-benchmark.ts)
- Evidence index: [`docs/benchmark-evidence-index.md`](./benchmark-evidence-index.md)
- Command: `bun run eval:proven-benchmark`

## Headline

**Canonical benchmark: 87.6% (78/89)** on the proven subset using the **History-Aware Policy**.

That is the benchmark variant that best matches the current agent design: deterministic extraction plus recent workflow/job history for intermittent detection.

## What The Number Means

The benchmark source of truth contains 89 documented cases drawn from the 107-case proven ground-truth corpus in [`evals/proven-ground-truth.json`](../evals/proven-ground-truth.json).

The benchmark subset spans 27 distinct repos. The full ground-truth corpus spans 29 distinct repos.

Within that 89-case subset:

- 35 cases have `failed_run_id` in the canonical ground-truth file
- 2 cases only retain `fix_run_id`
- 52 cases are historical-only in the current structured ground truth, so the benchmark remains reproducible from the benchmark manifest rather than from raw run metadata alone

This is why the benchmark source of truth lives in `evals/proven-benchmark.json` instead of being inferred from narrative docs.

The direct public evidence for each scored benchmark case lives in [`docs/benchmark-evidence-index.md`](./benchmark-evidence-index.md) and [`evals/proven-benchmark-evidence.json`](../evals/proven-benchmark-evidence.json).

## Scorecard

| Method | Correct | Accuracy | CODE_BREAK | INTERMITTENT | ENVIRONMENT | INFRA |
|--------|---------|----------|------------|--------------|-------------|-------|
| Rules Only | 30/89 | 33.7% | 30/41 | 0/36 | 0/11 | 0/1 |
| History-Aware Policy (canonical) | 78/89 | **87.6%** | 41/41 | 36/36 | 1/11 | 0/1 |
| Retry-Only Policy | 53/89 | 59.6% | 41/41 | 12/36 | 0/11 | 0/1 |

## Which Number To Use

Use **87.6% (78/89)** as the repo headline when you need one benchmark number.

Use the other two numbers only as supporting ablations:

- [`docs/archive/benchmarks/proven-accuracy-v2.md`](./archive/benchmarks/proven-accuracy-v2.md) is the scripts-only baseline
- [`docs/archive/benchmarks/intermittent-reeval.md`](./archive/benchmarks/intermittent-reeval.md) is the workflow-history lift
- [`docs/archive/benchmarks/full-agent-proven-accuracy.md`](./archive/benchmarks/full-agent-proven-accuracy.md) is the run-attempt-only ablation

## Important Caveats

- This is a benchmark on a documented 89-case subset, not the full 107-case ground-truth corpus.
- It measures benchmark policy outcomes that are now checked in explicitly, not a fully automated replay of every historical GitHub run.
- Newer reasoning changes like per-job last-green narrowing and richer retry guidance are not benchmarked by this score yet.

If a future benchmark supersedes this one, update `evals/proven-benchmark.json` and re-run the scorer instead of editing percentage claims by hand.
