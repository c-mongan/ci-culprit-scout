---
name: ci-eval
description: Use when someone wants to evaluate the CI triage agent's accuracy, run it against collected failures, benchmark classification quality, or says "how accurate is the agent." Also fires on "test the agent," "eval the triage," "score the classifier," "run against known failures," "benchmark the agent," "test against real repos," or "run the benchmark." This is the evaluation/benchmarking skill — it runs the triage pipeline against labeled failures and scores accuracy.
context: fork
agent: ci-culprit-scout
allowed-tools: Bash, Read, Grep, Glob, WebSearch, WebFetch, mcp__posthog__query-run, mcp__posthog__experiment-create, mcp__posthog__experiment-results-get, mcp__posthog__survey-create, mcp__posthog__insight-create-from-query
---

# CI Eval — Agent Accuracy Evaluation

Run the CI Culprit Scout triage pipeline against collected failures with known ground truth. Score classification accuracy, culprit identification, and signal quality.

## What this evaluates

1. **Classification accuracy** — Did the agent classify the failure correctly? (INFRA / INTERMITTENT / ENVIRONMENT / CODE BREAK)
2. **Confidence calibration** — When the agent says "high confidence," is it right more often than when it says "low confidence"?
3. **Culprit identification** — For code breaks, did the agent identify the correct commit?
4. **Signal quality** — Did the scripts extract the right errors, file paths, and patterns?
5. **Generality** — Does it work on repos beyond the training fixtures?

## PostHog MCP Tools

When PostHog MCP tools are available (prefixed `mcp__posthog__`), use them for pulling historical data, setting up experiments, and creating feedback loops:

| Tool | Use for |
|------|---------|
| `mcp__posthog__query-run` | Pull historical `ci-failure-analysis` events for accuracy analysis |
| `mcp__posthog__experiment-create` | Set up A/B tests for classification strategies |
| `mcp__posthog__survey-create` | Create "was this triage helpful?" feedback surveys |
| `mcp__posthog__insight-create-from-query` | Create eval accuracy dashboards |
| `mcp__posthog__dashboard-create` | Create a dedicated eval results dashboard |
| `mcp__posthog__cohorts-create` | Create cohorts of repos/jobs for segmented evaluation |

## Workflow

### Stage 1: Identify eval dataset

**Option A: Use existing fixtures**
```bash
# List available test fixtures
cat test/fixtures/fixture-index.json | jq '.failed_runs[] | {run_id, workflow, failure_reason: .failed_job.failure_reason}'
ls test/fixtures/external/
```

**Option B: Collect new failures from a target repo**
```bash
# Fetch recent failures
gh api "repos/{owner}/{repo}/actions/runs?status=failure&per_page=20" \
  --jq '.workflow_runs[] | {id, name, head_sha, head_branch, created_at}'
```

For each failure, fetch the log and save it as a fixture:
```bash
gh api "repos/{owner}/{repo}/actions/runs/{run_id}/jobs" \
  --jq '.jobs[] | select(.conclusion == "failure") | .id' | while read job_id; do
  gh api "repos/{owner}/{repo}/actions/jobs/${job_id}/logs" > "test/fixtures/external/{repo}-{job_id}.txt"
done
```

**Option C: Use PostHog to find diverse failures**

Via MCP (preferred):
```
mcp__posthog__query-run({
  "query": {
    "kind": "HogQLQuery",
    "query": "SELECT properties.repository AS repo, properties.name AS job_name, properties.runId AS run_id, properties.conclusion, timestamp FROM events WHERE event = 'ci-metrics-job' AND properties.conclusion = 'failure' AND timestamp >= now() - INTERVAL 30 DAY ORDER BY timestamp DESC LIMIT 50"
  }
})
```

Via HogQL fallback:
```hogql
SELECT
  properties.repository AS repo,
  properties.name AS job_name,
  properties.runId AS run_id,
  properties.conclusion,
  timestamp
FROM events
WHERE event = 'ci-metrics-job'
  AND properties.conclusion = 'failure'
  AND timestamp >= now() - INTERVAL 30 DAY
ORDER BY timestamp DESC
LIMIT 50
```

**Option D: Pull historical triage events from PostHog**

Use past `ci-failure-analysis` events as the eval dataset — these already have classifications that can be validated:
```
mcp__posthog__query-run({
  "query": {
    "kind": "HogQLQuery",
    "query": "SELECT properties.repo, properties.job_name, properties.run_id, properties.classification, properties.confidence, properties.error_signatures, properties.culprit_sha, timestamp FROM events WHERE event = 'ci-failure-analysis' AND timestamp >= now() - INTERVAL 90 DAY ORDER BY timestamp DESC LIMIT 100"
  }
})
```

This gives you the agent's historical classifications to compare against ground truth.

### Stage 2: Define ground truth

For each failure in the eval set, the ground truth must include:
- **Expected classification:** INFRA | INTERMITTENT | ENVIRONMENT | CODE BREAK
- **Expected confidence:** high | medium | low
- **Expected culprit SHA** (for code breaks only)
- **Key error string** that should be extracted
- **Source:** how the ground truth was determined (manual review, rerun confirmed, etc.)

Store ground truth in a JSON file:
```json
{
  "eval_set": [
    {
      "id": "markupsafe-wheel",
      "fixture": "test/fixtures/logs/log-job-67751717878.txt",
      "repo": "example-org/ci-observability-demo",
      "expected": {
        "classification": "environment",
        "confidence": "high",
        "key_error": "markupsafe.*no wheel",
        "culprit_sha": null
      },
      "source": "manual review — dependency platform mismatch, not transient infra"
    }
  ]
}
```

### Stage 3: Run the pipeline

For each fixture in the eval set, run the deterministic pipeline stages:

```bash
# Step 1: Parse logs
cat {fixture_path} | bun run .claude/skills/ci-culprit-scout/scripts/parse-logs.ts > /tmp/eval-{id}-structure.json

# Step 2: Collect infra signals
cat /tmp/eval-{id}-structure.json | jq '[.errors[].message]' | bun run .claude/skills/ci-culprit-scout/scripts/collect-signals.ts > /tmp/eval-{id}-signals.json
```

Then apply YOUR classification reasoning to the signals, just as you would in a real triage.

### Stage 4: Score results

For each eval case, compare your classification against ground truth:

| Metric | Definition |
|--------|-----------|
| **Classification match** | Did your classification match the expected? |
| **Confidence match** | Did your confidence level match? |
| **Error extraction** | Did the scripts extract the key error string? |
| **Culprit match** | (Code breaks only) Did you identify the right commit? |
| **False positive rate** | How often did infra patterns fire on non-infra errors? |

### Stage 5: Report

Present results as an eval scorecard:

```
## CI Culprit Scout — Eval Report

### Dataset
- {N} failures evaluated
- Sources: {list repos/fixture sources}
- Date range: {first} to {last}

### Classification Accuracy
| Metric | Score |
|--------|-------|
| Correct classification | X/N (Y%) |
| Correct confidence | X/N (Y%) |
| Error extraction rate | X/N (Y%) |
| Culprit identification | X/M (Y%) — M code breaks |

### Confusion Matrix
|                | Predicted INFRA | Predicted INTERMITTENT | Predicted ENV | Predicted CODE BREAK |
|----------------|----------------|----------------------|--------------|---------------------|
| Actual INFRA   | ...            | ...                  | ...          | ...                 |
| Actual INTER   | ...            | ...                  | ...          | ...                 |
| Actual ENV     | ...            | ...                  | ...          | ...                 |
| Actual CODE    | ...            | ...                  | ...          | ...                 |

### Failure Analysis
For each misclassification:
- Case: {id}
- Expected: {expected}, Got: {actual}
- Why: {reasoning about what went wrong}
- Fix: {what would improve the agent for this case}

### Pattern Coverage
- Infra patterns matched: X unique categories
- Unmatched errors that should have matched: {list}
- False positive pattern matches: {list}
```

### Stage 6: Record eval results to PostHog

Record eval results as PostHog events for longitudinal tracking:

```bash
curl -s -X POST "https://eu.i.posthog.com/capture/" -H "Content-Type: application/json" \
  -d '{"api_key":"phc_...","event":"ci-eval-run","distinct_id":"ci-eval","properties":{"total":N,"correct":X,"accuracy_pct":Y,"eval_set_size":N,"timestamp":"..."}}'
```

### Stage 7: A/B test classification strategies (optional)

Use PostHog experiments to compare different classification approaches:

```
mcp__posthog__experiment-create({
  "name": "Classification Strategy — v2 vs v1",
  "description": "Compare updated classification reasoning framework against baseline",
  "feature_flag_key": "ci-classification-strategy",
  "parameters": {
    "feature_flag_variants": [
      {"key": "control", "name": "v1 baseline", "rollout_percentage": 50},
      {"key": "test", "name": "v2 updated", "rollout_percentage": 50}
    ]
  },
  "filters": {
    "events": [{"id": "ci-failure-analysis", "name": "CI Failure Analysis"}]
  }
})
```

This lets you run two classification strategies in parallel and compare accuracy. The experiment tracks which strategy produced higher-confidence, correct classifications.

### Stage 8: Set up feedback surveys (optional)

Create a "was this triage helpful?" survey to collect human feedback on triage quality:

```
mcp__posthog__survey-create({
  "name": "CI Triage Feedback",
  "description": "Collects feedback on CI Culprit Scout triage accuracy",
  "type": "popover",
  "questions": [
    {
      "type": "rating",
      "question": "Was this CI triage accurate?",
      "display": "emoji",
      "scale": 5,
      "lowerBoundLabel": "Completely wrong",
      "upperBoundLabel": "Spot on"
    },
    {
      "type": "single_choice",
      "question": "What was the correct classification?",
      "choices": ["Infra", "Intermittent", "Environment", "Code Break", "The agent got it right"]
    },
    {
      "type": "open",
      "question": "Any additional context?"
    }
  ],
  "conditions": {
    "events": {"values": [{"name": "ci-failure-analysis"}]}
  }
})
```

Survey responses feed back into the eval pipeline — they provide ground truth labels from the people closest to each failure.

### Stage 9: Create eval accuracy dashboard (optional)

Build a persistent dashboard to track agent accuracy over time:

**Step 1: Create the dashboard**
```
mcp__posthog__dashboard-create({
  "name": "CI Culprit Scout — Eval Accuracy",
  "description": "Tracks classification accuracy, confidence calibration, and improvement over time"
})
```

**Step 2: Add accuracy insights** using `mcp__posthog__insight-create-from-query`:

1. **Accuracy Over Time** — weekly classification accuracy from `ci-eval-run` events
```
mcp__posthog__insight-create-from-query({
  "query": {
    "kind": "HogQLQuery",
    "query": "SELECT toStartOfWeek(timestamp) AS week, avg(properties.accuracy_pct) AS accuracy_pct, sum(properties.total) AS total_evals FROM events WHERE event = 'ci-eval-run' AND timestamp >= now() - INTERVAL 12 WEEK GROUP BY week ORDER BY week DESC"
  },
  "name": "Eval Accuracy Trend",
  "dashboards": [<dashboard_id>]
})
```

2. **Confidence Calibration** — from `reference/hogql-queries.md` → "Classification Accuracy Over Time"

3. **Classification Distribution** — breakdown of INFRA/INTERMITTENT/ENVIRONMENT/CODE BREAK over time

4. **Survey Feedback Summary** — aggregate ratings from the feedback survey

### Stage 10: Improvement recommendations

Based on the eval results, recommend specific improvements:
- New infra patterns to add
- Worked examples to add to the agent brain
- Classification framework clarifications
- Script improvements

## Benchmark Mode

When asked to "run the benchmark" or "test against real repos":
1. Use evals/benchmark-repos.json for the default repo set
2. Collect 2-3 failures per repo via evals/collect.ts
3. Run the full triage pipeline on each
4. Score accuracy and produce the scorecard

## Rules

1. Be honest about accuracy — don't cherry-pick results
2. Ground truth must be determined independently of the agent — manual review or confirmed via rerun
3. Every misclassification should have a root cause analysis
4. The eval should test generality — include repos the agent hasn't seen before
5. Track eval results over time to measure improvement
6. The ENVIRONMENT vs INFRA distinction is the hardest to get right — pay special attention to it
7. Use MCP tools for PostHog queries when available — they're faster and return structured data
8. Experiments and surveys are optional but valuable — suggest them when the user wants to improve the agent systematically

## Related Skills

See also: /ci-culprit-scout (the skill being evaluated), /ci-health for historical data
