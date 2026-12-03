# PostHog Setup Guide for CI Culprit Scout

This guide covers alerts, webhook destinations, and dashboard templates for monitoring CI failure triage events in PostHog.

Examples below assume the EU PostHog region, but replace the host and project settings with your own environment before using them.

All configurations use the `ci-failure-analysis` event emitted by the agent's `buildCapturePayload` function.

## Event Semantics

Before building alerts and dashboards, treat these fields as first-class:

- `triage_version`
  - `baseline-v1` = baseline triage
  - `agent-v1` = agent-assisted final verdict
- `classification`
  - `baseline-v1` may emit `unknown` when the baseline triage cannot prove the cause
  - `agent-v1` should be treated as the richer investigative result when it exists

Recommended dashboarding rule:

- use `baseline-v1` for volume, baseline trends, and memory
- use `agent-v1` when you want the best available final investigative verdict
- track `classification = unknown` separately, because it represents cases that need deeper investigation rather than a confident machine diagnosis

---

## 1. Alerts Setup

### Alert: Failure Rate Spike

Fires when the total failure count increases more than 50% week-over-week.

**Setup steps:**

1. Go to **Data Management > Actions** and create an action called `CI Failure Analysis` matching events where `event = ci-failure-analysis`.
2. Navigate to **Insights > New Insight**.
3. Choose **Trends** view.
4. Select event `ci-failure-analysis`, aggregate by **Total count**, breakdown by **Week**.
5. Add a **Formula**: `(A - B) / B * 100` where A = current week count, B = previous week count.
6. Save the insight as "CI Failure Rate WoW".
7. Click **Alerts > New Alert** on the saved insight.
8. Configure:
   - **Name:** Failure rate spike
   - **Condition:** Value is greater than 50
   - **Check frequency:** Daily
   - **Notification channel:** Select your Slack webhook (see section 2)
9. Save the alert.

### Alert: High Infra Failures

Fires when more than 5 infra-classified failures occur within a 24-hour window.

**Setup steps:**

1. Navigate to **Insights > New Insight**.
2. Choose **Trends** view.
3. Select event `ci-failure-analysis`, add filter: `classification = infra`.
4. Aggregate by **Total count**, date range: **Last 24 hours**.
5. Save the insight as "Infra Failures - 24h".
6. Click **Alerts > New Alert**.
7. Configure:
   - **Name:** High infra failures
   - **Condition:** Value is greater than 5
   - **Check frequency:** Hourly
   - **Notification channel:** Your Slack webhook
8. Save the alert.

### Alert: Low Confidence Triage

Fires when low-confidence triage events spike, indicating the agent is encountering unfamiliar failure patterns.

**Setup steps:**

1. Navigate to **Insights > New Insight**.
2. Choose **Trends** view.
3. Select event `ci-failure-analysis`, add filter: `confidence = low`.
4. Aggregate by **Total count**, date range: **Last 24 hours**.
5. Save the insight as "Low Confidence Triages - 24h".
6. Click **Alerts > New Alert**.
7. Configure:
   - **Name:** Low confidence triage
   - **Condition:** Value is greater than 3
   - **Check frequency:** Hourly
   - **Notification channel:** Your Slack webhook
8. Save the alert.

---

## 2. Slack / Webhook Destination Setup

### Creating the Webhook Destination

1. Go to **Project Settings > Integrations > Webhooks**.
2. Click **New Webhook Destination**.
3. Enter your Slack incoming webhook URL (create one at https://api.slack.com/messaging/webhooks).
4. Give it a name like `CI Scout Notifications`.
5. Test the connection and save.

### Filtering Events by Classification

To route different classification types to different Slack channels, create two separate webhook subscriptions:

**Channel: `#ci-breaks` (code-break failures)**

1. Go to **Data Pipelines > Destinations > New Destination**.
2. Select **Webhook**.
3. Set the webhook URL to your `#ci-breaks` Slack incoming webhook.
4. Under **Filters**, add:
   - Event name: `ci-failure-analysis`
   - Property filter: `classification = code-break`
5. Configure the message template (see below).
6. Save and enable.

**Channel: `#ci-infra` (infrastructure failures)**

1. Repeat the above steps with a new destination.
2. Set the webhook URL to your `#ci-infra` Slack incoming webhook.
3. Under **Filters**, add:
   - Event name: `ci-failure-analysis`
   - Property filter: `classification = infra`
4. Configure the message template (see below).
5. Save and enable.

### Slack Message Template

Use this template for the webhook body to get readable Slack notifications:

```json
{
  "text": ":rotating_light: CI Failure Triaged",
  "blocks": [
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "*CI Failure Triaged*\n*Repo:* {event.properties.repo}\n*Job:* {event.properties.job_name}\n*Classification:* {event.properties.classification}\n*Confidence:* {event.properties.confidence}\n*Branch:* {event.properties.branch}\n*Fix:* {event.properties.fix_suggestion}"
      }
    },
    {
      "type": "context",
      "elements": [
        {
          "type": "mrkdwn",
          "text": "Run ID: {event.properties.run_id} | Triage version: {event.properties.triage_version}"
        }
      ]
    }
  ]
}
```

---

## 3. CDP Destination: Auto-Notify on High-Confidence Code Breaks

PostHog's CDP (Customer Data Platform) lets you create **Destinations** that fire automatically when incoming events match a filter. This is the recommended way to get real-time Slack notifications when the agent identifies a confident code break — no polling, no cron jobs, no external glue.

This works with events from both triage paths (`baseline-v1` and `agent-v1`), since both emit the same `ci-failure-analysis` event schema with the same property names.

### 3a. Create the Slack Destination

1. Go to **Data Pipelines > Destinations** in PostHog.
2. Click **New Destination** and select the **Slack** template (`template-slack`).
3. Connect your **Slack workspace** via the OAuth integration prompt.
4. Choose the **channel** to post to (e.g. `#ci-breaks`).
5. Optionally set the bot name to `CI Culprit Scout` and the emoji to `:rotating_light:`.

### 3b. Configure Filtering

In the destination's **Filtering** step, set:

- **Match event:** `ci-failure-analysis`
- **Property filters:**
  - `classification` equals `code-break`
  - `confidence` equals `high`

This ensures the destination only fires for high-confidence code break verdicts. Low-confidence or non-code-break events are silently ignored.

> **Tip:** You can also use the SQL filter mode for more complex conditions, e.g. to also include `medium` confidence events from `agent-v1` only:
> ```sql
> event = 'ci-failure-analysis'
>   AND properties.classification = 'code-break'
>   AND (properties.confidence = 'high'
>        OR (properties.confidence = 'medium' AND properties.triage_version = 'agent-v1'))
> ```

### 3c. Configure the Message Blocks

In the **Blocks** (JSON) input, use the following template. PostHog's Slack destination passes the event object, so you can reference `event.properties.*` fields directly:

```json
[
  {
    "type": "header",
    "text": {
      "type": "plain_text",
      "text": "Code Break Detected"
    }
  },
  {
    "type": "section",
    "fields": [
      { "type": "mrkdwn", "text": "*Repo:*\n{event.properties.repo}" },
      { "type": "mrkdwn", "text": "*Job:*\n{event.properties.job_name}" },
      { "type": "mrkdwn", "text": "*Culprit SHA:*\n`{event.properties.culprit_sha}`" },
      { "type": "mrkdwn", "text": "*Author:*\n{event.properties.culprit_author}" },
      { "type": "mrkdwn", "text": "*Branch:*\n{event.properties.branch}" },
      { "type": "mrkdwn", "text": "*Confidence:*\n{event.properties.confidence}" }
    ]
  },
  {
    "type": "section",
    "text": {
      "type": "mrkdwn",
      "text": "*Suggested Fix:*\n{event.properties.fix_suggestion}"
    }
  },
  {
    "type": "context",
    "elements": [
      {
        "type": "mrkdwn",
        "text": "Triage: {event.properties.triage_version} | Run: {event.properties.run_id} | Errors: {event.properties.error_signatures}"
      }
    ]
  }
]
```

Set the **Text** (fallback) input to:

```
Code break in {event.properties.repo} — culprit {event.properties.culprit_sha} by {event.properties.culprit_author}. Fix: {event.properties.fix_suggestion}
```

### 3d. Test and Enable

1. Use the destination's **Testing** tab to send a real event and confirm the Slack message renders correctly.
2. Check the **Metrics** and **Logs** tabs to monitor delivery success and inspect any errors.
3. Toggle the destination to **Enabled**.

### 3e. Sample Webhook Payload

For reference, this is the shape of the `ci-failure-analysis` event that PostHog forwards to the destination. All properties come from the `buildCapturePayload` function in `src/posthog/recorder.ts`:

```json
{
  "event": "ci-failure-analysis",
  "distinct_id": "ci-scout-owner/repo-name",
  "properties": {
    "repo": "owner/repo-name",
    "run_id": "12345678",
    "job_name": "test-unit",
    "classification": "code-break",
    "confidence": "high",
    "head_sha": "abc1234def5678",
    "branch": "feature/auth-refactor",
    "workflow_name": "CI",
    "culprit_sha": "abc1234",
    "culprit_author": "alice",
    "error_signatures": ["sha256:9f86d0..."],
    "duration_ms": 1823,
    "failed_step_count": 1,
    "suspect_count": 1,
    "matched_categories": [],
    "suggested_action": "review_commit",
    "triage_version": "agent-v1",
    "signal_count": 4,
    "unmatched_count": 0,
    "fix_suggestion": "Commit abc1234 removed the null check on line 42 of auth.py — restore the guard.",
    "$groups": {
      "repo": "owner/repo-name",
      "ci_job": "test-unit"
    }
  }
}
```

### 3f. Other Destination Ideas

The same filtering approach works with any PostHog CDP destination template, not just Slack:

| Destination | Use case |
|---|---|
| **Slack** (`template-slack`) | Real-time team notification for code breaks |
| **Webhook** | Forward to PagerDuty, Opsgenie, or a custom API |
| **Microsoft Teams** | Teams-based notification for code breaks |
| **Email** | Daily digest of unresolved high-confidence verdicts |

---

## 4. Dashboard Templates

### Dashboard: CI Health Overview

A high-level view of CI failure trends across all monitored repositories.

**Panels to create:**

1. **Failure Rate Trend** (Trends)
   - Event: `ci-failure-analysis`, total count, grouped by day
   - Date range: Last 30 days
   - Shows overall triage volume over time

2. **Classification Breakdown** (Trends, pie chart)
   - Event: `ci-failure-analysis`, total count, breakdown by `classification`
   - Date range: Last 30 days
   - Shows proportion of infra vs code-break vs intermittent vs environment

3. **Top Failing Jobs** (Table / SQL)
   - Use the Repo-Level Health Summary HogQL query from the reference
   - Or create a table insight: event `ci-failure-analysis`, count, breakdown by `job_name`, sorted descending
   - Date range: Last 30 days

4. **Confidence Distribution** (Trends, bar chart)
   - Event: `ci-failure-analysis`, total count, breakdown by `confidence`
   - Date range: Last 30 days

5. **Avg Triage Duration** (Trends, number)
   - Event: `ci-failure-analysis`, aggregate by average of `duration_ms`
   - Date range: Last 7 days

### Dashboard: Flaky Test Tracker

Focused on intermittent failures -- the jobs that pass sometimes and fail other times.

**Panels to create:**

1. **Intermittent Failures Over Time** (Trends)
   - Event: `ci-failure-analysis`, filter `classification = intermittent`, total count, grouped by day
   - Date range: Last 30 days

2. **Top Flaky Jobs** (SQL)
   - Use the Top Flaky Jobs HogQL query from the reference
   - Shows jobs with 15-60% failure rate, ordered by volume

3. **Failure Rate by Job** (Table)
   - Event: `ci-metrics-job`, breakdown by `name`
   - Show total count and failure count side-by-side
   - Date range: Last 14 days

4. **Stability Score Trend** (Trends)
   - Event: `ci-failure-analysis`, filter `classification = intermittent`, count, grouped by week
   - Compare week-over-week to see if flakiness is improving or worsening

5. **Flaky Jobs by Repo** (Table)
   - Event: `ci-failure-analysis`, filter `classification = intermittent`, breakdown by `repo` then `job_name`
   - Date range: Last 30 days

### Dashboard: Triage Accuracy

Monitors how well the agent is performing its classifications.

**Panels to create:**

1. **Confidence Calibration Over Time** (Trends)
   - Event: `ci-failure-analysis`, total count, breakdown by `confidence`, grouped by week
   - Date range: Last 12 weeks
   - Watch for the high-confidence percentage declining

2. **Classification Distribution** (Trends, pie chart)
   - Event: `ci-failure-analysis`, total count, breakdown by `classification`
   - Date range: Last 30 days

3. **Low Confidence Events** (Table / SQL)
   - Use Classification Accuracy Over Time HogQL query from the reference
   - Filter for events where `confidence = low`
   - Show `repo`, `job_name`, `error_signatures`, `classification`

4. **Signal Count vs Confidence** (SQL)
   - HogQL: `SELECT properties.confidence, avg(properties.signal_count), avg(properties.unmatched_count) FROM events WHERE event = 'ci-failure-analysis' AND timestamp >= now() - INTERVAL 30 DAY GROUP BY properties.confidence`
   - Verifies that higher signal counts correlate with higher confidence

5. **Triage Version Comparison** (Trends)
   - Event: `ci-failure-analysis`, total count, breakdown by `triage_version`
   - Date range: Last 30 days
   - Track adoption and compare performance across agent versions

6. **Unknown Baseline Volume** (Trends)
   - Event: `ci-failure-analysis`, filter `classification = unknown` and `triage_version = baseline-v1`
   - Date range: Last 30 days
   - Tracks where deterministic automation is handing off to deeper investigation
