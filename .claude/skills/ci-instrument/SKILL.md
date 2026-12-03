---
name: ci-instrument
description: Use when someone wants to set up CI metrics, add PostHog tracking to their CI pipeline, instrument GitHub Actions for failure tracking, or says "set up CI monitoring." Also fires on "I want CI analytics," "track our build failures," or "add PostHog to CI." This is the setup/instrumentation skill — it creates the GitHub Action and PostHog configuration so that /ci-health and /ci-culprit-scout have data to work with.
context: fork
agent: ci-culprit-scout
allowed-tools: Bash, Read, Grep, Glob, WebSearch, WebFetch, mcp__posthog__alert-create, mcp__posthog__dashboard-create, mcp__posthog__insight-create-from-query, mcp__posthog__cdp-functions-create, mcp__posthog__event-definitions-list
---

# CI Instrument — PostHog CI Metrics Setup

Set up a GitHub Action that sends CI job results to PostHog as `ci-metrics-job` events. This feeds data into `/ci-health` (trend analysis) and `/ci-culprit-scout` (intermittent detection, last-green-SHA lookup).

## What gets instrumented

A reusable GitHub Action workflow that fires `on: workflow_run: completed` and sends one `ci-metrics-job` event per job to PostHog. Each event includes: repo, workflow name, job name, conclusion, SHA, branch, run ID, duration, runner OS.

## PostHog MCP Tools

When PostHog MCP tools are available (prefixed `mcp__posthog__`), use them to verify setup and create starter infrastructure:

| Tool | Use for |
|------|---------|
| `mcp__posthog__event-definitions-list` | Verify `ci-metrics-job` events are flowing after setup |
| `mcp__posthog__query-run` | Run verification queries to confirm data is arriving |
| `mcp__posthog__alert-create` | Set up default alerts (failure rate spike, infra spike) |
| `mcp__posthog__cdp-functions-create` | Set up Slack/webhook notifications for CI failures |
| `mcp__posthog__dashboard-create` | Create a starter CI dashboard |
| `mcp__posthog__insight-create-from-query` | Add insights to the starter dashboard |
| `mcp__posthog__properties-list` | Verify event properties are correctly structured |

## Workflow

### Stage 1: Assess current state

Check what's already configured:

```bash
# Check for existing PostHog CI integration
ls -la .github/workflows/ci-metrics*.yml 2>/dev/null
# Check for PostHog API key in secrets
gh secret list 2>/dev/null | grep -i posthog
# Check existing workflows to understand the CI structure
ls .github/workflows/
```

### Stage 2: Collect configuration

Ask the user for (or detect from existing config):
- **PostHog project token** — the `phc_...` token (write-only, safe for CI)
- **PostHog host** — `https://eu.i.posthog.com` (EU) or `https://us.i.posthog.com` (US)
- **Which workflows to track** — default: all (`types: [completed]`)

### Stage 3: Create the GitHub Action

Create `.github/workflows/ci-metrics.yml`:

```yaml
name: CI Metrics
on:
  workflow_run:
    workflows: ["*"]
    types: [completed]

permissions:
  actions: read

jobs:
  record-metrics:
    runs-on: ubuntu-latest
    steps:
      - name: Fetch job results
        id: jobs
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          JOBS=$(gh api "repos/${{ github.repository }}/actions/runs/${{ github.event.workflow_run.id }}/jobs" \
            --jq '[.jobs[] | {
              name: .name,
              conclusion: .conclusion,
              started_at: .started_at,
              completed_at: .completed_at,
              runner_name: .runner_name,
              runner_os: .labels[0]
            }]')
          echo "jobs<<EOF" >> $GITHUB_OUTPUT
          echo "$JOBS" >> $GITHUB_OUTPUT
          echo "EOF" >> $GITHUB_OUTPUT

      - name: Send to PostHog
        env:
          POSTHOG_PROJECT_TOKEN: ${{ secrets.POSTHOG_PROJECT_TOKEN }}
          POSTHOG_HOST: ${{ secrets.POSTHOG_HOST }}
        run: |
          echo '${{ steps.jobs.outputs.jobs }}' | jq -c '.[]' | while read -r job; do
            NAME=$(echo "$job" | jq -r '.name')
            CONCLUSION=$(echo "$job" | jq -r '.conclusion')
            STARTED=$(echo "$job" | jq -r '.started_at')
            COMPLETED=$(echo "$job" | jq -r '.completed_at')
            RUNNER_OS=$(echo "$job" | jq -r '.runner_os // "unknown"')

            # Calculate duration
            if [ "$STARTED" != "null" ] && [ "$COMPLETED" != "null" ]; then
              START_TS=$(date -d "$STARTED" +%s 2>/dev/null || date -j -f "%Y-%m-%dT%H:%M:%SZ" "$STARTED" +%s 2>/dev/null || echo 0)
              END_TS=$(date -d "$COMPLETED" +%s 2>/dev/null || date -j -f "%Y-%m-%dT%H:%M:%SZ" "$COMPLETED" +%s 2>/dev/null || echo 0)
              DURATION_S=$((END_TS - START_TS))
            else
              DURATION_S=0
            fi

            curl -s -X POST "${POSTHOG_HOST:-https://eu.i.posthog.com}/capture/" \
              -H "Content-Type: application/json" \
              -d "{
                \"api_key\": \"${POSTHOG_PROJECT_TOKEN}\",
                \"event\": \"ci-metrics-job\",
                \"distinct_id\": \"ci-metrics-${{ github.repository }}\",
                \"\$groups\": {
                  \"repo\": \"${{ github.repository }}\",
                  \"ci_job\": \"${NAME}\"
                },
                \"properties\": {
                  \"repository\": \"${{ github.repository }}\",
                  \"name\": \"${NAME}\",
                  \"conclusion\": \"${CONCLUSION}\",
                  \"sha\": \"${{ github.event.workflow_run.head_sha }}\",
                  \"ref\": \"${{ github.event.workflow_run.head_branch }}\",
                  \"runId\": \"${{ github.event.workflow_run.id }}\",
                  \"workflow\": \"${{ github.event.workflow_run.name }}\",
                  \"runner_os\": \"${RUNNER_OS}\",
                  \"duration_s\": ${DURATION_S},
                  \"event_type\": \"${{ github.event.workflow_run.event }}\"
                }
              }"
          done
          echo "Sent $(echo '${{ steps.jobs.outputs.jobs }}' | jq length) job events to PostHog"
```

### Stage 4: Set the secret

Guide the user to add the PostHog project token as a repository secret:

```bash
# Option A: Using gh CLI (requires admin access)
gh secret set POSTHOG_PROJECT_TOKEN --body "phc_YOUR_KEY_HERE"
gh secret set POSTHOG_HOST --body "https://eu.i.posthog.com"

# Option B: Manual
# Go to repo Settings > Secrets and variables > Actions > New repository secret
# Name: POSTHOG_PROJECT_TOKEN, Value: your phc_... token
# Name: POSTHOG_HOST, Value: https://eu.i.posthog.com (or us)
```

### Stage 5: Verify events are flowing

After the next CI run completes, verify events are arriving in PostHog.

**Via MCP (preferred):**

First, check that the event type is registered:
```
mcp__posthog__event-definitions-list({})
```
Look for `ci-metrics-job` in the results. If it's there, events are flowing.

Then verify with a query:
```
mcp__posthog__query-run({
  "query": {
    "kind": "HogQLQuery",
    "query": "SELECT properties.name, properties.conclusion, properties.sha, timestamp FROM events WHERE event = 'ci-metrics-job' AND properties.repository = '{owner/repo}' ORDER BY timestamp DESC LIMIT 5"
  }
})
```

Also verify properties are correctly structured:
```
mcp__posthog__properties-list({})
```
Confirm properties like `name`, `conclusion`, `sha`, `ref`, `runId`, `duration_s` are present.

**Via curl fallback:**
```hogql
SELECT properties.name, properties.conclusion, properties.sha, timestamp
FROM events
WHERE event = 'ci-metrics-job'
  AND properties.repository = '{owner/repo}'
ORDER BY timestamp DESC
LIMIT 5
```

If no events appear, check:
1. The secret name matches (`POSTHOG_PROJECT_TOKEN`)
2. The workflow has `actions: read` permission
3. The `workflow_run` trigger is correctly configured

### Stage 6: Set up default alerts

After verifying events are flowing, set up default alerts using MCP tools:

**Failure rate spike alert:**
First create an insight for failure rate, then attach an alert:
```
mcp__posthog__insight-create-from-query({
  "query": {
    "kind": "HogQLQuery",
    "query": "SELECT count() AS total, countIf(properties.conclusion = 'failure') AS failures, round(countIf(properties.conclusion = 'failure') / count() * 100, 1) AS failure_rate_pct FROM events WHERE event = 'ci-metrics-job' AND properties.repository = '{owner/repo}' AND timestamp >= now() - INTERVAL 24 HOUR"
  },
  "name": "CI Failure Rate (24h) — {repo}",
  "description": "Tracks CI failure rate over the last 24 hours"
})
```

Then create the alert:
```
mcp__posthog__alert-create({
  "insight_id": <insight_id_from_above>,
  "name": "CI Failure Rate Spike — {repo}",
  "condition": {"type": "absolute_value", "threshold": 30},
  "subscribed_users": []
})
```

**Infra failure spike alert** (optional):
```
mcp__posthog__alert-create({
  "insight_id": <infra_insight_id>,
  "name": "Infra Failure Spike — {repo}",
  "condition": {"type": "absolute_value", "threshold": 5},
  "subscribed_users": []
})
```

### Stage 7: Set up Slack/webhook notifications (optional)

If the user wants CI failure notifications in Slack or via webhook, use CDP functions:

```
mcp__posthog__cdp-functions-create({
  "name": "CI Failure Slack Notification — {repo}",
  "description": "Sends a Slack message when a CI job fails",
  "type": "destination",
  "filters": {
    "events": [{"id": "ci-metrics-job", "properties": [{"key": "conclusion", "value": "failure"}]}]
  },
  "inputs": {
    "webhook_url": "<user's Slack webhook URL>",
    "message_format": "CI failure: {{properties.name}} on {{properties.repository}} ({{properties.ref}}) — SHA {{properties.sha}}"
  }
})
```

Ask the user for their Slack webhook URL or webhook endpoint before creating this.

### Stage 8: Create starter CI dashboard (optional)

If the user wants a dashboard, create one with core CI health insights:

**Step 1: Create the dashboard**
```
mcp__posthog__dashboard-create({
  "name": "CI Health — {repo}",
  "description": "CI pipeline health monitoring. Created by CI Culprit Scout."
})
```

**Step 2: Add core insights** using `mcp__posthog__insight-create-from-query` for each:

1. **Failure Rate by Job** — per-job failure rates over 30 days
2. **Weekly Trend** — week-over-week failure rate trend
3. **Recent Failures** — last 10 failures with details
4. **Top Flaky Jobs** — jobs with 15-60% failure rate

See `reference/hogql-queries.md` for the exact HogQL for each.

### Stage 9: PostHog group configuration (optional)

For best analytics in PostHog, set up groups:

1. **repo** group type — allows filtering dashboards by repository
2. **ci_job** group type — allows per-job analysis

This happens automatically when events are sent with `$groups`, but the group types need to be created in PostHog Settings > Groups.

## Stage 10: Troubleshooting

If events don't appear in PostHog after the first CI run:

1. **Check the CI run logs** — look for the "CI Metrics" job. Did it run? What was its output?
2. **Verify the secret** — `POSTHOG_PROJECT_TOKEN` must be set in repo Settings > Secrets > Actions
3. **Check the PostHog instance** — EU uses `eu.i.posthog.com`, US uses `us.i.posthog.com`
4. **Check event names** — events should appear as `ci-metrics` and `ci-metrics-job` in PostHog
5. **Timing** — events can take 1-2 minutes to appear in PostHog after capture
6. **Verify via API** — if MCP available: `event-definitions-list` to check if events exist. Otherwise: check PostHog UI > Activity > Live Events
7. **Common issues:**
   - `if: always()` missing on the ci-metrics job — it won't run if earlier jobs fail
   - `actions: read` permission missing — the PostHog action needs it to read job data
   - Wrong token type — project tokens start with `phc_`, personal API keys start with `phx_`

## Rules

1. Never commit secrets to the repo — always use GitHub Secrets
2. The PostHog project token (`phc_...`) is write-only and safe for CI
3. Use the EU PostHog host by default (`eu.i.posthog.com`) unless the user specifies US
4. The `workflow_run` trigger is the correct approach — it runs after CI completes, not during
5. Always verify the setup works before declaring success
6. If the user already has CI metrics configured, say so and suggest `/ci-health` instead
7. Use MCP tools for verification and setup when available — they're faster and more reliable than manual curl
8. Always ask before creating Slack/webhook notifications — the user needs to provide their webhook URL

## Related Skills

See also: /ci-health to view data after setup, /ci-culprit-scout to triage failures
