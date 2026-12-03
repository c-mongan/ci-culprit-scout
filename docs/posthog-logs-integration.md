# PostHog Logs Integration for CI Culprit Scout

## TL;DR

PostHog Logs accepts standard OpenTelemetry (OTLP) log data over HTTP -- no vendor SDK needed. We can ship CI failure logs from GitHub Actions by `curl`-ing the OTLP JSON endpoint at `https://eu.i.posthog.com/i/v1/logs` with a project token. This gives us persistent cross-repo log search, HogQL joins with existing `ci-metrics-job` events, and eliminates GitHub's 90-day log deletion problem.

---

## Part 1: Research Findings

### 1.1 PostHog Logs Ingestion API

**Endpoint:** `https://<region>.i.posthog.com/i/v1/logs`
- US: `https://us.i.posthog.com/i/v1/logs`
- EU: `https://eu.i.posthog.com/i/v1/logs`

**Authentication** (two options):
```
Authorization: Bearer phc_<project_token>
```
```
/i/v1/logs?token=phc_<project_token>
```

Use your **project token** (starts with `phc_`). Do NOT use a personal API key (`phx_`).

**Supported formats:**
- JSON (`Content-Type: application/json`) -- standard OTLP `ExportLogsServiceRequest`
- JSONL (`Content-Type: application/json`) -- one `ExportLogsServiceRequest` per line
- Protobuf (`Content-Type: application/x-protobuf`) -- standard OTLP protobuf encoding

**Yes, it is fully OTLP-compatible.** No vendor-specific SDK needed. Any OpenTelemetry client or collector works.

### 1.2 OTLP Log Format (JSON)

The request body is a standard OTLP `ExportLogsServiceRequest`:

```json
{
  "resourceLogs": [
    {
      "resource": {
        "attributes": [
          { "key": "service.name", "value": { "stringValue": "my-repo" } },
          { "key": "deployment.environment", "value": { "stringValue": "ci" } }
        ]
      },
      "scopeLogs": [
        {
          "scope": { "name": "ci-culprit-scout", "version": "1.0.0" },
          "logRecords": [
            {
              "timeUnixNano": "1544712660300000000",
              "observedTimeUnixNano": "1544712660300000000",
              "severityNumber": 17,
              "severityText": "ERROR",
              "body": { "stringValue": "The actual log line content" },
              "attributes": [
                { "key": "ci.run_id", "value": { "stringValue": "12345" } },
                { "key": "ci.job_name", "value": { "stringValue": "tests" } }
              ]
            }
          ]
        }
      ]
    }
  ]
}
```

### 1.3 ClickHouse Schema (`logs32` table)

PostHog stores OTLP logs in a `logs32` ClickHouse table with these fields:

| Field | Type | Source |
|-------|------|--------|
| `body` | String | Log record `body.stringValue` |
| `severity_text` | LowCardinality(String) | Log record `severityText` |
| `severity_number` | Int32 | Log record `severityNumber` |
| `service_name` | LowCardinality(String) | Resource attribute `service.name` |
| `resource_attributes` | Map(String, String) | All resource attributes |
| `attributes_map_str` | Map(String, String) | All log record attributes |
| `timestamp` | DateTime64(6) | Log record `timeUnixNano` |
| `observed_timestamp` | DateTime64(6) | Log record `observedTimeUnixNano` |
| `trace_id` | String | Log record `traceId` |
| `span_id` | String | Log record `spanId` |
| `event_name` | String | Log record event name |
| `instrumentation_scope` | String | Scope name |

**Key insight:** `service_name` is extracted from `resource.attributes["service.name"]` and stored as a first-class indexed column. This is how we filter by repo.

### 1.4 PostHog MCP `logs-query` Tool

The PostHog MCP server provides a `logs-query` tool for searching logs:

```json
{
  "tool": "logs-query",
  "parameters": {
    "dateFrom": "2024-01-01T00:00:00Z",    // required, ISO 8601
    "dateTo": "2024-01-02T00:00:00Z",      // required, ISO 8601
    "severityLevels": ["error", "fatal"],   // optional, filter by severity
    "serviceNames": ["owner/repo"],         // optional, filter by service
    "searchTerm": "OOMKilled",             // optional, free text search
    "orderBy": "latest",                    // "latest" or "earliest"
    "limit": 100,                           // 1-1000, default 100
    "after": "cursor_value"                 // pagination cursor
  }
}
```

### 1.5 HogQL Access

Logs are also queryable via HogQL through the `log_entries` table (legacy) and `logs32` table (new Logs product). Example:

```sql
SELECT timestamp, severity_text, body, service_name,
       resource_attributes['ci.run_id'] AS run_id
FROM logs32
WHERE service_name = 'owner/repo'
  AND severity_text IN ('ERROR', 'FATAL')
  AND timestamp >= now() - INTERVAL 24 HOUR
ORDER BY timestamp DESC
LIMIT 50
```

### 1.6 Existing PostHog GitHub Action

The [PostHog GitHub Action](https://github.com/PostHog/posthog-github-action) currently:
- Captures workflow-level events (duration, status)
- Captures job-level events as `{event}-job` (e.g., `ci-metrics-job`)
- Uses the PostHog capture API (`/capture/`), not the logs endpoint
- Sends events with `distinctId: "posthog-github-action"`
- Groups by `owner/repo/run_id`

It does **not** ship actual log content. It only sends metadata (duration, conclusion, job name).

### 1.7 OpenTelemetry Collector Approach

An OTel Collector could be used in CI, but it is overkill for our use case:
- Adds ~50MB to CI runner setup (download + extract collector binary)
- Requires a config file for exporters
- We only need to ship logs on failure, not continuously
- A simple `curl` POST achieves the same result in one step

**Verdict:** Direct HTTP POST via `curl` is simpler and faster for CI log shipping.

---

## Part 2: Integration Design

### 2.1 GitHub Action Step: Ship Failed Job Logs to PostHog

A single composite step that runs `if: failure()`, downloads failed job logs, and ships them to PostHog Logs via the OTLP HTTP endpoint.

```yaml
# example GitHub Actions workflow (add after existing test/build jobs)

ship-ci-logs:
  name: Ship CI Logs to PostHog
  needs: [test, build, lint]  # list all CI jobs
  if: failure()
  runs-on: ubuntu-latest
  steps:
    - name: Ship failed job logs to PostHog Logs
      env:
        POSTHOG_PROJECT_TOKEN: ${{ secrets.POSTHOG_PROJECT_TOKEN }}
        POSTHOG_LOGS_URL: https://eu.i.posthog.com/i/v1/logs
        GH_TOKEN: ${{ github.token }}
      run: |
        # 1. Fetch all failed jobs for this run
        FAILED_JOBS=$(gh api "repos/${{ github.repository }}/actions/runs/${{ github.run_id }}/jobs" \
          --jq '[.jobs[] | select(.conclusion == "failure") | {id, name, conclusion, started_at, completed_at}]')

        echo "Failed jobs: $(echo "$FAILED_JOBS" | jq length)"

        # 2. For each failed job, fetch logs and ship to PostHog
        echo "$FAILED_JOBS" | jq -c '.[]' | while read -r JOB; do
          JOB_ID=$(echo "$JOB" | jq -r '.id')
          JOB_NAME=$(echo "$JOB" | jq -r '.name')
          STARTED_AT=$(echo "$JOB" | jq -r '.started_at')
          COMPLETED_AT=$(echo "$JOB" | jq -r '.completed_at')

          echo "Fetching logs for job: $JOB_NAME ($JOB_ID)"

          # Fetch the raw log (GitHub returns plain text)
          LOG_CONTENT=$(gh api "repos/${{ github.repository }}/actions/jobs/${JOB_ID}/logs" 2>/dev/null || echo "Failed to fetch logs")

          # Truncate to ~500KB to stay under PostHog's 20MB request limit
          # (most CI logs are under this, but safety first)
          LOG_CONTENT=$(echo "$LOG_CONTENT" | head -c 512000)

          # Convert timestamps to nanoseconds for OTLP
          # Use started_at for the log timestamp
          TIMESTAMP_NS=$(date -d "$STARTED_AT" +%s%N 2>/dev/null || date -j -f "%Y-%m-%dT%H:%M:%SZ" "$STARTED_AT" +%s 2>/dev/null)000000000
          NOW_NS=$(date +%s%N 2>/dev/null || echo "$(date +%s)000000000")

          # 3. Build OTLP ExportLogsServiceRequest JSON
          PAYLOAD=$(jq -n \
            --arg body "$LOG_CONTENT" \
            --arg service "${{ github.repository }}" \
            --arg run_id "${{ github.run_id }}" \
            --arg run_attempt "${{ github.run_attempt }}" \
            --arg job_name "$JOB_NAME" \
            --arg job_id "$JOB_ID" \
            --arg branch "${{ github.ref_name }}" \
            --arg sha "${{ github.sha }}" \
            --arg workflow "${{ github.workflow }}" \
            --arg actor "${{ github.actor }}" \
            --arg event "${{ github.event_name }}" \
            --arg started_at "$STARTED_AT" \
            --arg completed_at "$COMPLETED_AT" \
            --arg ts "$NOW_NS" \
            '{
              resourceLogs: [{
                resource: {
                  attributes: [
                    { key: "service.name", value: { stringValue: $service } },
                    { key: "deployment.environment", value: { stringValue: "ci" } },
                    { key: "ci.provider", value: { stringValue: "github-actions" } }
                  ]
                },
                scopeLogs: [{
                  scope: { name: "ci-log-shipper", version: "1.0.0" },
                  logRecords: [{
                    timeUnixNano: $ts,
                    observedTimeUnixNano: $ts,
                    severityNumber: 17,
                    severityText: "ERROR",
                    body: { stringValue: $body },
                    attributes: [
                      { key: "ci.run_id", value: { stringValue: $run_id } },
                      { key: "ci.run_attempt", value: { stringValue: $run_attempt } },
                      { key: "ci.job_name", value: { stringValue: $job_name } },
                      { key: "ci.job_id", value: { stringValue: $job_id } },
                      { key: "ci.branch", value: { stringValue: $branch } },
                      { key: "ci.sha", value: { stringValue: $sha } },
                      { key: "ci.workflow", value: { stringValue: $workflow } },
                      { key: "ci.actor", value: { stringValue: $actor } },
                      { key: "ci.event", value: { stringValue: $event } },
                      { key: "ci.started_at", value: { stringValue: $started_at } },
                      { key: "ci.completed_at", value: { stringValue: $completed_at } },
                      { key: "ci.log_type", value: { stringValue: "job_output" } }
                    ]
                  }]
                }]
              }]
            }')

          # 4. POST to PostHog Logs OTLP endpoint
          HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
            -X POST "${POSTHOG_LOGS_URL}" \
            -H "Authorization: Bearer ${POSTHOG_PROJECT_TOKEN}" \
            -H "Content-Type: application/json" \
            -d "$PAYLOAD")

          echo "Shipped logs for $JOB_NAME -> HTTP $HTTP_STATUS"
        done
```

### 2.2 Attribute Schema

Consistent attribute naming so all repos produce queryable, joinable data:

**Resource attributes** (set once per log batch, describe the source):

| Attribute | Value | Purpose |
|-----------|-------|---------|
| `service.name` | `owner/repo` (e.g., `acme/api`) | Primary filter key. Maps to `service_name` column. |
| `deployment.environment` | `"ci"` | Distinguish CI logs from app logs |
| `ci.provider` | `"github-actions"` | Support future CI providers |

**Log record attributes** (set per log entry, describe the specific failure):

| Attribute | Value | Purpose |
|-----------|-------|---------|
| `ci.run_id` | GitHub run ID | Join with `ci-metrics-job` events |
| `ci.run_attempt` | Attempt number | Track retries |
| `ci.job_name` | Job name | Filter by job |
| `ci.job_id` | Job ID | Unique identifier |
| `ci.branch` | Branch name | Filter by branch |
| `ci.sha` | Commit SHA | Link to specific commit |
| `ci.workflow` | Workflow name | Filter by workflow |
| `ci.actor` | Who triggered | Attribution |
| `ci.event` | `push`/`pull_request` | Trigger type |
| `ci.started_at` | ISO timestamp | Job timing |
| `ci.completed_at` | ISO timestamp | Job timing |
| `ci.log_type` | `"job_output"` | Distinguish from future log types |

**Severity mapping:**
- Failed job output: `severityNumber: 17` (`ERROR`)
- Warnings in logs: `severityNumber: 13` (`WARN`) -- future enhancement
- Info/success steps: `severityNumber: 9` (`INFO`) -- if we ever ship passing logs

### 2.3 Updated Agent Brain: Query PostHog Logs Instead of GitHub API

The ci-culprit-scout agent brain should be updated to try PostHog Logs first, falling back to GitHub API:

**Current flow (Stage 2: Extract Errors):**
```
gh api "repos/{owner}/{repo}/actions/jobs/{job_id}/logs"
```

**New flow (PostHog Logs first, GitHub fallback):**
```
Step 1: Query PostHog Logs via MCP
  logs-query({
    serviceNames: ["owner/repo"],
    severityLevels: ["error", "fatal"],
    searchTerm: "<run_id>",        # or filter by ci.run_id attribute
    dateFrom: "<run_start - 1h>",
    dateTo: "<now>",
    limit: 50
  })

Step 2: If no results (repo hasn't set up log shipping yet), fall back to:
  gh api "repos/{owner}/{repo}/actions/jobs/{job_id}/logs"
```

**New HogQL queries for the reference file:**

```sql
-- Find CI failure logs for a specific run
SELECT timestamp, severity_text, body,
       attributes_map_str['ci.job_name'] AS job_name,
       attributes_map_str['ci.sha'] AS sha
FROM logs32
WHERE service_name = '{owner}/{repo}'
  AND attributes_map_str['ci.run_id'] = '{run_id}'
ORDER BY timestamp DESC

-- Cross-repo error search (e.g., find all OOM errors)
SELECT service_name, timestamp, body,
       attributes_map_str['ci.job_name'] AS job_name,
       attributes_map_str['ci.branch'] AS branch
FROM logs32
WHERE severity_text = 'ERROR'
  AND body LIKE '%OOMKilled%'
  AND timestamp >= now() - INTERVAL 7 DAY
ORDER BY timestamp DESC
LIMIT 50

-- Join logs with ci-failure-analysis events
SELECT
  l.service_name AS repo,
  l.body AS log_content,
  e.properties.classification AS classification,
  e.properties.confidence AS confidence,
  l.attributes_map_str['ci.job_name'] AS job_name
FROM logs32 AS l
JOIN events AS e
  ON e.event = 'ci-failure-analysis'
  AND e.properties.run_id = l.attributes_map_str['ci.run_id']
WHERE l.service_name = '{owner}/{repo}'
  AND l.timestamp >= now() - INTERVAL 24 HOUR
ORDER BY l.timestamp DESC
```

### 2.4 Enhanced Log Shipping: Split by Step (Future Enhancement)

The basic design ships one log entry per failed job (the entire job output as a single body). A future enhancement could parse the log into individual steps and ship each as a separate log record:

```json
{
  "resourceLogs": [{
    "resource": { "attributes": [/* same */] },
    "scopeLogs": [{
      "scope": { "name": "ci-log-shipper" },
      "logRecords": [
        {
          "severityText": "INFO",
          "body": { "stringValue": "Step: Setup Node.js (passed)" },
          "attributes": [
            { "key": "ci.step_name", "value": { "stringValue": "Setup Node.js" } },
            { "key": "ci.step_status", "value": { "stringValue": "passed" } }
          ]
        },
        {
          "severityText": "ERROR",
          "body": { "stringValue": "Step: Run tests (FAILED)\n<full step output>" },
          "attributes": [
            { "key": "ci.step_name", "value": { "stringValue": "Run tests" } },
            { "key": "ci.step_status", "value": { "stringValue": "failed" } }
          ]
        }
      ]
    }]
  }]
}
```

This would enable queries like "show me all failures in the 'Run tests' step across all repos."

---

## Part 3: Advantages Over Current Approach

| Dimension | Current (GitHub API) | With PostHog Logs |
|-----------|---------------------|-------------------|
| **Retention** | 90 days (GitHub deletes) | Configurable (PostHog retains) |
| **Cross-repo search** | Impossible (must query each repo) | `SELECT * FROM logs32 WHERE body LIKE '%OOM%'` |
| **Correlation** | Manual (separate tools) | HogQL JOIN between logs and `ci-failure-analysis` events |
| **Speed** | ~2s per `gh api` call | Instant via MCP `logs-query` |
| **Structured attributes** | None (raw text) | `ci.run_id`, `ci.job_name`, `ci.sha`, etc. |
| **Historical patterns** | Requires per-repo API calls | `SELECT service_name, COUNT(*) FROM logs32 GROUP BY 1` |
| **Auth** | Requires `gh` CLI auth per repo | Single PostHog token |
| **Cost** | Free (GitHub API) | Free first 50GB/month, then $0.25/GB |

### Cost Estimate

A typical CI failure log is 10-100KB. At 100 failures/day across 10 repos:
- 100 failures x 100KB = 10MB/day = 300MB/month
- Well within the free 50GB/month tier

---

## Part 4: Implementation Plan

### Phase 1: MVP (ship logs, query via MCP)

1. **Create a reusable GitHub Action step** (the YAML from section 2.1) that any repo can add to their workflow
2. **Add log shipping to the existing `ci-instrument` skill** so it sets this up when instrumenting a repo
3. **Update the agent brain** to try `logs-query` MCP tool before falling back to `gh api`
4. **Add HogQL queries** to `reference/hogql-queries.md` for log-based triage

### Phase 2: Enhanced (step-level logs, cross-repo dashboards)

5. **Parse logs into steps** before shipping (use `parse-logs.ts` in the shipping step)
6. **Build cross-repo dashboards** in PostHog (error patterns across all instrumented repos)
7. **Create HogQL joins** between `logs32` and `ci-failure-analysis` events

### Phase 3: Advanced (OTel Collector, real-time)

8. **OpenTelemetry Collector** for repos that want continuous log shipping (not just on failure)
9. **Trace correlation** between CI logs and application traces
10. **Alerting** on log patterns via PostHog's alert system

---

## Part 5: Reference Links

- [PostHog Logs documentation](https://posthog.com/docs/logs)
- [PostHog Logs getting started](https://posthog.com/docs/logs/start-here)
- [PostHog Logs installation (other languages / HTTP)](https://posthog.com/docs/logs/installation/other)
- [PostHog Logs installation (Node.js)](https://posthog.com/docs/logs/installation/nodejs)
- [PostHog Logs best practices](https://posthog.com/docs/logs/best-practices)
- [PostHog Logs troubleshooting](https://posthog.com/docs/logs/troubleshooting)
- [PostHog Logs API reference](https://posthog.com/docs/api/logs)
- [PostHog MCP debugging with logs](https://posthog.com/docs/logs/debugging-with-mcp)
- [PostHog GitHub Action](https://github.com/PostHog/posthog-github-action)
- [OTLP logs JSON format example](https://github.com/open-telemetry/opentelemetry-proto/blob/main/examples/logs.json)
- [OpenTelemetry OTLP specification](https://opentelemetry.io/docs/specs/otlp/)
- [PostHog Logs blog (beta)](https://posthog.com/blog/logs-beta)
- [PostHog Logs blog (GA)](https://posthog.com/blog/logs-ga)
- [How PostHog uses Logs](https://posthog.com/blog/how-posthog-uses-logs)
