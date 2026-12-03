# Eval Collection Pipeline

Downloads real CI failures from open-source repos via GitHub API and saves them as structured test fixtures for evaluating the CI Culprit Scout triage agent.

## Prerequisites

- [Bun](https://bun.sh) runtime
- [GitHub CLI](https://cli.github.com/) (`gh`) authenticated with a token that has `repo` scope

## Quick Start

```bash
# Score the canonical proven benchmark
bun run eval:proven-benchmark

# Generate the benchmark evidence index
bun run eval:benchmark-evidence

# Single repo — collect 5 recent failures
bun run evals/collect.ts --repo pytorch/pytorch --count 5

# Single repo — only failures after a date
bun run evals/collect.ts --repo vercel/next.js --count 3 --since 2025-09-01

# Batch — collect from all configured repos
bun run evals/collect.ts --batch evals/repos.json

# Help
bun run evals/collect.ts --help
```

## Output Structure

```
evals/fixtures/{repo_name}/{run_id}/
  metadata.json              # Run metadata (id, sha, branch, event, etc.)
  jobs/
    {job_id}.json             # Job metadata (name, conclusion, steps)
    {job_id}.log              # Raw job log text
```

## Batch Config

Edit `evals/repos.json` to configure which repos and how many failures to collect:

```json
{
  "repos": [
    { "name": "pytorch/pytorch", "count": 10 },
    { "name": "grafana/grafana", "count": 10 }
  ]
}
```

## Labeling

After collection, label failures in `evals/labeled/manifest.json`:

```json
{
  "version": 1,
  "labels": [
    {
      "repo": "pytorch/pytorch",
      "run_id": "12345",
      "job_id": "67890",
      "classification": "infra",
      "confidence": "high",
      "source": "heuristic",
      "notes": "Docker rate limit"
    }
  ]
}
```

Valid classifications: `infra`, `code-break`, `intermittent`, `environment`, `unknown`.

## Notes

- `evals/fixtures/` is gitignored (raw logs can be huge)
- The script adds 100ms delay between API calls to stay under GitHub's rate limit
- 404s and rate limit responses are handled gracefully (logged and skipped)
- Only failed jobs are saved by default (use `--failed-only false` to save all)
- The canonical benchmark source of truth is `evals/proven-benchmark.json`, not any markdown doc
- The public evidence bridge for benchmark cases is generated into `evals/proven-benchmark-evidence.json` and `docs/benchmark-evidence-index.md`
