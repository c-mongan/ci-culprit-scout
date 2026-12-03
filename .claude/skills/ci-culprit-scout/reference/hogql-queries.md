# PostHog HogQL Queries Reference

These queries require PostHog MCP with `ci-metrics-job` events configured.

## Running Queries via MCP

When PostHog MCP tools are available, use `mcp__posthog__query-run` instead of curl. It handles authentication and returns structured JSON.

**MCP tool call format:**
```
mcp__posthog__query-run({
  "query": {
    "kind": "HogQLQuery",
    "query": "SELECT ... FROM events WHERE ..."
  }
})
```

**Example — find recent failures:**
```
mcp__posthog__query-run({
  "query": {
    "kind": "HogQLQuery",
    "query": "SELECT properties.runId AS run_id, properties.name AS job_name, properties.conclusion, timestamp FROM events WHERE event = 'ci-metrics-job' AND properties.conclusion = 'failure' AND timestamp >= now() - INTERVAL 24 HOUR ORDER BY timestamp DESC LIMIT 10"
  }
})
```

If MCP is not loaded, fall back to curl:
```bash
curl -s -X POST "https://eu.i.posthog.com/api/projects/{project_id}/query/" \
  -H "Authorization: Bearer {personal_api_key}" \
  -H "Content-Type: application/json" \
  -d '{"query": {"kind": "HogQLQuery", "query": "SELECT ..."}}'
```

---

## Find Recent Failures

Returns failed CI runs from the last 24 hours.

```hogql
SELECT properties.runId AS run_id, properties.name AS job_name,
  properties.sha AS sha, properties.ref AS branch,
  properties.repository AS repo, properties.conclusion AS conclusion, timestamp
FROM events
WHERE event = 'ci-metrics-job' AND properties.conclusion = 'failure'
  AND timestamp >= now() - INTERVAL 24 HOUR
ORDER BY timestamp DESC LIMIT 10
```

## 90-Day Failure Rate for a Job

Calculates overall and failure-specific counts for a given job and branch over 90 days. Useful for gauging whether a job is chronically unhealthy.

```hogql
SELECT count() AS total,
  countIf(properties.conclusion = 'failure') AS failures,
  round(countIf(properties.conclusion = 'failure') / count() * 100, 1) AS failure_rate_pct
FROM events
WHERE event = 'ci-metrics-job' AND properties.name = '{job_name}'
  AND properties.ref = '{branch}'
  AND timestamp >= now() - INTERVAL 90 DAY
```

## Recent History for Intermittent Detection

Fetches the last 20 conclusions for a job/branch over 7 days. A failure rate of 15-60% with passes interspersed indicates intermittent failure.

```hogql
SELECT properties.conclusion, properties.sha, timestamp
FROM events
WHERE event = 'ci-metrics-job' AND properties.name = '{job_name}'
  AND properties.ref = '{branch}'
  AND timestamp >= now() - INTERVAL 7 DAY
ORDER BY timestamp DESC LIMIT 20
```

## Find Last Green SHA

Finds the most recent successful run for a job/branch before a known failure timestamp. Used to define the commit range for bisection.

```hogql
SELECT properties.sha AS last_green_sha, timestamp
FROM events
WHERE event = 'ci-metrics-job' AND properties.name = '{job_name}'
  AND properties.ref = '{branch}' AND properties.conclusion = 'success'
  AND timestamp < '{failure_timestamp}'
ORDER BY timestamp DESC LIMIT 1
```

---

## Failure Streak Detection

Uses window functions to find consecutive failures for a job. Groups adjacent failures into streaks and reports how long each streak lasted. Useful for spotting jobs that stay broken for extended periods.

```hogql
SELECT job_name, streak_id,
  min(ts) AS streak_start, max(ts) AS streak_end,
  count() AS consecutive_failures
FROM (
  SELECT
    properties.name AS job_name,
    timestamp AS ts,
    properties.conclusion AS conclusion,
    row_number() OVER (PARTITION BY properties.name ORDER BY timestamp)
      - row_number() OVER (PARTITION BY properties.name, properties.conclusion ORDER BY timestamp)
      AS streak_id
  FROM events
  WHERE event = 'ci-metrics-job'
    AND properties.name = '{job_name}'
    AND timestamp >= now() - INTERVAL 30 DAY
)
WHERE conclusion = 'failure'
GROUP BY job_name, streak_id
ORDER BY consecutive_failures DESC
LIMIT 20
```

## Mean Time Between Failures (MTBF)

Uses LAG to calculate the time between consecutive failures for a job. A low MTBF signals a chronically broken job that needs structural attention.

```hogql
SELECT job_name,
  avg(gap_seconds) AS avg_mtbf_seconds,
  round(avg(gap_seconds) / 3600, 1) AS avg_mtbf_hours,
  min(gap_seconds) AS min_gap_seconds,
  count() AS failure_count
FROM (
  SELECT
    properties.name AS job_name,
    timestamp AS ts,
    dateDiff('second',
      LAG(timestamp) OVER (PARTITION BY properties.name ORDER BY timestamp),
      timestamp
    ) AS gap_seconds
  FROM events
  WHERE event = 'ci-metrics-job'
    AND properties.conclusion = 'failure'
    AND properties.name = '{job_name}'
    AND timestamp >= now() - INTERVAL 90 DAY
)
WHERE gap_seconds IS NOT NULL
GROUP BY job_name
```

## Error Signature Frequency

Shows the most common error signatures across all repos from triage events. Helps identify systemic issues that affect multiple projects.

```hogql
SELECT
  arrayJoin(properties.error_signatures) AS signature,
  count() AS occurrences,
  uniq(properties.repo) AS affected_repos,
  groupUniqArray(5)(properties.repo) AS sample_repos,
  groupUniqArray(3)(properties.classification) AS classifications
FROM events
WHERE event = 'ci-failure-analysis'
  AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY signature
ORDER BY occurrences DESC
LIMIT 25
```

## Classification Accuracy Over Time

Tracks the confidence distribution of triage classifications by week. Declining high-confidence rates may indicate new failure patterns the agent hasn't learned yet.

```hogql
SELECT
  toStartOfWeek(timestamp) AS week,
  count() AS total_triages,
  countIf(properties.confidence = 'high') AS high_confidence,
  countIf(properties.confidence = 'medium') AS medium_confidence,
  countIf(properties.confidence = 'low') AS low_confidence,
  round(countIf(properties.confidence = 'high') / count() * 100, 1) AS high_pct,
  round(countIf(properties.confidence = 'low') / count() * 100, 1) AS low_pct
FROM events
WHERE event = 'ci-failure-analysis'
  AND timestamp >= now() - INTERVAL 12 WEEK
GROUP BY week
ORDER BY week DESC
```

## Top Flaky Jobs

Identifies jobs with a 15-60% failure rate, the hallmark of intermittent/flaky failures. Ordered by total run count so the most impactful flaky jobs surface first.

```hogql
SELECT
  properties.name AS job_name,
  properties.repository AS repo,
  count() AS total_runs,
  countIf(properties.conclusion = 'failure') AS failures,
  round(countIf(properties.conclusion = 'failure') / count() * 100, 1) AS failure_rate_pct
FROM events
WHERE event = 'ci-metrics-job'
  AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY job_name, repo
HAVING failure_rate_pct >= 15 AND failure_rate_pct <= 60
ORDER BY total_runs DESC
LIMIT 20
```

## Repo-Level Health Summary

Provides a per-repo breakdown of failure classifications, confidence, and triage speed. Use this to compare CI health across your entire portfolio of repositories.

```hogql
SELECT
  properties.repo AS repo,
  count() AS total_triages,
  countIf(properties.classification = 'infra') AS infra_count,
  countIf(properties.classification = 'code-break') AS code_break_count,
  countIf(properties.classification = 'intermittent') AS intermittent_count,
  countIf(properties.classification = 'environment') AS environment_count,
  round(countIf(properties.classification = 'infra') / count() * 100, 1) AS infra_rate_pct,
  round(countIf(properties.classification = 'code-break') / count() * 100, 1) AS code_break_rate_pct,
  round(avg(properties.duration_ms), 0) AS avg_triage_ms,
  round(countIf(properties.confidence = 'high') / count() * 100, 1) AS high_confidence_pct
FROM events
WHERE event = 'ci-failure-analysis'
  AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY repo
ORDER BY total_triages DESC
```
