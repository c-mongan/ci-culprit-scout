---
name: ci-health
description: Use IMMEDIATELY when someone asks about CI trends, failure rates, flaky tests, build health, test reliability, or "how is CI doing." Also fires when asked to find flaky tests, identify the worst CI jobs, or analyze failure patterns over time. This is the analytics/trends skill — for triaging a specific failure, use ci-culprit-scout instead.
context: fork
agent: ci-culprit-scout
allowed-tools: Bash, Read, Grep, Glob, WebSearch, WebFetch, mcp__posthog__query-run, mcp__posthog__query-generate-hogql-from-question, mcp__posthog__insights-get-all, mcp__posthog__dashboard-get, mcp__posthog__alert-list, mcp__posthog__cohorts-list
---

# CI Health — Trends & Flakiness Analysis

Query PostHog and GitHub for CI health metrics: failure rates, flaky tests, reliability trends, and chronic problem areas.

## Prerequisites

This skill requires `ci-metrics-job` events in PostHog. If the repo doesn't have PostHog CI metrics configured, tell the user to run `/ci-instrument` first, then come back.

## PostHog MCP Tools

When PostHog MCP tools are available (prefixed `mcp__posthog__`), use them for all PostHog interactions. They handle auth automatically and return structured data.

| Tool | Use for |
|------|---------|
| `mcp__posthog__query-run` | **All HogQL queries** — failure rates, flaky jobs, streaks, trends. Preferred over curl. |
| `mcp__posthog__query-generate-hogql-from-question` | Generate HogQL from natural language when you need a custom query |
| `mcp__posthog__insights-get-all` | List existing insights/saved queries — show what dashboards already exist |
| `mcp__posthog__dashboard-get` | Fetch an existing dashboard's data to display to the user |
| `mcp__posthog__dashboard-create` | Create a new CI health dashboard programmatically |
| `mcp__posthog__insight-create-from-query` | Save a HogQL query as a persistent insight on a dashboard |
| `mcp__posthog__alert-list` | Show current alerts — what failure conditions are already being monitored |
| `mcp__posthog__alert-create` | Set up new alerts for failure rate thresholds |

**Running a HogQL query via MCP:**
```
mcp__posthog__query-run({
  "query": {
    "kind": "HogQLQuery",
    "query": "SELECT properties.name AS job_name, count() AS total, ... FROM events WHERE ..."
  }
})
```

## Workflow

### Stage 1: Identify the target

Accept: repo name, branch, time range, or "how is CI doing."
Defaults: current repo, `main` branch, last 30 days.

### Stage 2: Overall health snapshot

Query PostHog for aggregate metrics across all jobs on the target branch.

Use `mcp__posthog__query-run` (preferred) or curl fallback:

```hogql
SELECT
  properties.name AS job_name,
  count() AS total_runs,
  countIf(properties.conclusion = 'failure') AS failures,
  countIf(properties.conclusion = 'success') AS passes,
  round(countIf(properties.conclusion = 'failure') / count() * 100, 1) AS failure_rate_pct,
  min(timestamp) AS first_seen,
  max(timestamp) AS last_seen
FROM events
WHERE event = 'ci-metrics-job'
  AND properties.ref = '{branch}'
  AND properties.repository = '{owner/repo}'
  AND timestamp >= now() - INTERVAL {days} DAY
GROUP BY properties.name
ORDER BY failure_rate_pct DESC
```

Classify each job:
- **Healthy:** <5% failure rate
- **Flaky:** 5-40% failure rate with passes interspersed
- **Chronically broken:** >40% failure rate
- **Recently broken:** Was healthy, started failing in last 7 days

### Stage 3: Flaky test detection

For jobs with 5-40% failure rate, drill into error signatures to find specific flaky tests.

```hogql
SELECT
  properties.name AS job_name,
  properties.conclusion,
  properties.sha,
  timestamp
FROM events
WHERE event = 'ci-metrics-job'
  AND properties.name = '{job_name}'
  AND properties.ref = '{branch}'
  AND timestamp >= now() - INTERVAL 14 DAY
ORDER BY timestamp DESC
LIMIT 50
```

Look for the pattern: failure, pass, failure, pass — on the same branch with different SHAs. This is the definitive flakiness signal.

If `ci-failure-analysis` events exist (from previous `/ci-culprit-scout` triages), cross-reference error signatures:

```hogql
SELECT
  properties.job_name,
  arrayJoin(properties.error_signatures) AS sig,
  count() AS occurrences,
  countDistinct(properties.run_id) AS distinct_runs,
  min(timestamp) AS first_seen,
  max(timestamp) AS last_seen
FROM events
WHERE event = 'ci-failure-analysis'
  AND properties.repo = '{owner/repo}'
  AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY properties.job_name, sig
HAVING occurrences > 2
ORDER BY occurrences DESC
```

### Stage 4: Failure trend analysis

Track whether CI health is improving or degrading over time.

```hogql
SELECT
  toStartOfWeek(timestamp) AS week,
  count() AS total,
  countIf(properties.conclusion = 'failure') AS failures,
  round(countIf(properties.conclusion = 'failure') / count() * 100, 1) AS failure_rate_pct
FROM events
WHERE event = 'ci-metrics-job'
  AND properties.ref = '{branch}'
  AND properties.repository = '{owner/repo}'
  AND timestamp >= now() - INTERVAL 90 DAY
GROUP BY week
ORDER BY week ASC
```

### Stage 5: Check existing dashboards and alerts

Before creating anything new, check what already exists:

1. **List existing insights:** Use `mcp__posthog__insights-get-all` to see if CI health insights already exist
2. **Check dashboards:** Use `mcp__posthog__dashboard-get` for any CI-related dashboard
3. **List alerts:** Use `mcp__posthog__alert-list` to show what failure conditions are currently monitored

Present these to the user alongside the health report.

### Stage 6: Report

Present findings as a health dashboard:

```
## CI Health Report — {repo} ({branch})

### Overall: {Healthy|Needs Attention|Unhealthy}

| Job | Runs | Failure Rate | Status | Trend |
|-----|------|-------------|--------|-------|
| ... | ...  | ...         | ...    | ...   |

### Flaky Tests (if any)
- {test_name} — {X}% failure rate, {N} occurrences in last 14 days
- ...

### Trend
- Week of ...: X% failure rate
- Week of ...: Y% failure rate
- Direction: {improving|stable|degrading}

### Existing Monitoring
- Dashboards: {list any existing CI dashboards}
- Alerts: {list any existing CI alerts}

### Recommendations
- ...
```

### Setup CI Dashboard (on user request)

If the user asks to set up a CI health dashboard, create one programmatically using PostHog MCP tools:

**Step 1: Create the dashboard**
```
mcp__posthog__dashboard-create({
  "name": "CI Health — {repo}",
  "description": "Automated CI health monitoring for {owner/repo}. Created by CI Culprit Scout."
})
```

**Step 2: Create insights and add them to the dashboard**

Create these core insights using `mcp__posthog__insight-create-from-query`:

1. **Failure Rate by Job** — the Stage 2 health snapshot query
2. **Weekly Trend** — the Stage 4 trend analysis query
3. **Top Flaky Jobs** — jobs with 15-60% failure rate (see `reference/hogql-queries.md` → "Top Flaky Jobs")
4. **Failure Streaks** — consecutive failure detection (see `reference/hogql-queries.md` → "Failure Streak Detection")
5. **MTBF** — mean time between failures (see `reference/hogql-queries.md` → "Mean Time Between Failures")

For each insight:
```
mcp__posthog__insight-create-from-query({
  "query": {
    "kind": "HogQLQuery",
    "query": "<the HogQL query>"
  },
  "name": "<insight name>",
  "description": "<what this shows>",
  "dashboards": [<dashboard_id from step 1>]
})
```

**Step 3: Set up alerts** (optional, if user wants notifications)
```
mcp__posthog__alert-create({
  "insight_id": <failure_rate_insight_id>,
  "name": "CI Failure Rate Spike — {repo}",
  "condition": {"type": "absolute_value", "threshold": 30},
  "subscribed_users": []
})
```

### GitHub API fallback (no PostHog)

If PostHog is not configured, use the GitHub API for a basic health check:

```bash
# Get last 100 workflow runs on the branch
gh api "repos/{owner}/{repo}/actions/runs?branch={branch}&per_page=100" \
  --jq '[.workflow_runs[] | {conclusion, name}] | group_by(.name) | .[] | {job: .[0].name, total: length, failures: [.[] | select(.conclusion == "failure")] | length}'
```

This gives a rough failure rate but no error signature analysis. Recommend `/ci-instrument` for deeper insights.

## Rules

1. This skill analyzes trends, not individual failures — for that, use `/ci-culprit-scout`
2. Always show the data, not just conclusions — failure rates, run counts, date ranges
3. If PostHog isn't configured, say so and offer the GitHub API fallback
4. Be honest about data limitations — 30 days of data is better than 7, 90 is better than 30
5. Recommend concrete actions: "mark test X as flaky," "investigate job Y," "run /ci-culprit-scout on the most recent failure of Z"
6. Use `mcp__posthog__query-run` for all HogQL queries when MCP is available — never fall back to curl unnecessarily
7. Check existing dashboards/alerts before creating new ones to avoid duplicates

## Related Skills

See also: /ci-culprit-scout to triage a specific failure, /ci-instrument to set up PostHog. For triaging a SPECIFIC failure that just happened, use /ci-culprit-scout instead.
