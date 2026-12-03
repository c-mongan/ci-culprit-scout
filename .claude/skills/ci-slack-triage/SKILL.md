---
name: ci-slack-triage
description: >-
  Format a ci-culprit-scout triage verdict as a Slack Block Kit message and
  POST it to a configured webhook. Only for high-confidence CODE_BREAK or
  recurring INTERMITTENT verdicts — avoids Slack noise for INFRA/unknown.
---

# ci-slack-triage — post CI triage to Slack

## When to use

- `classification: "CODE_BREAK"` AND `confidence: "high"`
- `classification: "INTERMITTENT"` AND this error signature has been seen ≥5 times in 14 days
- Explicit user request during triage ("ping the channel")

## When NOT to use

- INFRA / ENVIRONMENT / unknown classifications (too noisy for a shared channel)
- Low or medium confidence (avoid false accusations in public)
- `CI_SLACK_WEBHOOK_URL` env var unset (no-op with stderr warning)
- Same error signature was already posted in the last 60 minutes (check `tool-calls.jsonl` for dedupe)

## Required environment

- `CI_SLACK_WEBHOOK_URL` — Slack incoming webhook URL. The channel is encoded in the webhook itself.
- `CI_SLACK_CHANNEL` — optional display name (e.g. `#ci-failures`) used for logging only.

## Message format (Slack Block Kit)

Use Block Kit — header, section, context footer. Keep it scannable; assume mobile readers.

```json
{
  "blocks": [
    {
      "type": "header",
      "text": {
        "type": "plain_text",
        "text": "🔴 CI broke: <owner>/<repo>"
      }
    },
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "*Culprit:* `<sha>` by <author>\n*Tests:* `<test_list>`\n*Error:* `<one-line error>`"
      }
    },
    {
      "type": "context",
      "elements": [
        {
          "type": "mrkdwn",
          "text": "<{run_url}|View run> · confidence: high · agent-v1"
        }
      ]
    }
  ]
}
```

Fallback text (for notifications where Block Kit isn't rendered):

```
CI broke: <owner>/<repo> — <sha> by <author>. <one-line error>. <run_url>
```

## Step 1: Build the payload from the verdict JSON

Take `finalize-triage` output. Required fields: `classification`, `confidence`, `repo`, `culprit_sha`, `culprit_author`, `failing_tests`, `primary_error_message`, `run_url`.

Truncate `primary_error_message` to 200 chars for the section block.

## Step 2: POST to the webhook

Use curl — no Slack SDK dependency:

```bash
curl -s -X POST "$CI_SLACK_WEBHOOK_URL" \
  -H 'Content-Type: application/json' \
  --data "$PAYLOAD"
```

Check the response. Slack returns `ok` on success, `invalid_payload` / other strings on failure. Surface failures to stderr.

## Step 3: Record the post as a PostHog event

Emit `ci_slack_posted` with properties:

- `verdict_event_id` — the ci-failure-analysis event this post corresponds to
- `channel_display_name` — `$CI_SLACK_CHANNEL` or "unknown"
- `classification`
- `confidence`
- `error_signature` — the sha256 prefix

This lets the benchmark dashboard track which verdicts get broadcast vs which stay silent.

## Guardrails

- Never post the same error signature twice within 60 minutes (grep the session's `tool-calls.jsonl` for prior posts)
- Never @-mention individuals automatically — use the commit author's display name as plain text only
- Always include the run URL so reviewers can verify before taking action
- If the webhook POST fails, do NOT retry — emit a PostHog `ci_slack_failed` event and move on (Slack noise is better avoided than retried)
- Truncate any field >500 chars to prevent wall-of-text messages
