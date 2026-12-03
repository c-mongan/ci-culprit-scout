#!/usr/bin/env bash
# Hook: Stop (end of agent turn)
# Emits a ci_triage_session meta event to PostHog summarizing this session's
# tool calls and failures. Complements the primary ci-failure-analysis event
# that finalize-triage emits — this is agent self-observability, not verdict capture.
set -e

LOG_DIR="${CLAUDE_PROJECT_DIR:-.}/.claude/telemetry"
TOOL_LOG="$LOG_DIR/tool-calls.jsonl"

# Skip if nothing to report
[[ ! -f "$TOOL_LOG" ]] && exit 0
[[ ! -s "$TOOL_LOG" ]] && exit 0

# Load .env for POSTHOG_PROJECT_TOKEN
ENV_FILE="${CLAUDE_PROJECT_DIR:-.}/.env"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  source "$ENV_FILE"
  set +a
fi

API_KEY="${POSTHOG_PROJECT_TOKEN:-}"
HOST="${POSTHOG_HOST:-https://eu.i.posthog.com}"

# Silently skip if no token configured — meta-telemetry is best-effort
if [[ -z "$API_KEY" ]]; then
  rm -f "$TOOL_LOG"
  exit 0
fi

# Counts via awk — grep -c both prints its count and exits 1 on zero-match,
# which combined with set -e + jq --argjson would crash on the happy path
# (zero failures). awk always exits 0 and prints a clean integer.
TOOL_CALLS=$(awk 'END{print NR}' "$TOOL_LOG")
TOOL_FAILURES=$(awk '/"status":"failed"/{c++} END{print c+0}' "$TOOL_LOG")
# finalize-triage detection: matches both Bash invocations that include the
# finalize-triage path in tool_input_summary and any direct tool_name match.
FINALIZE_CALLED=$(awk '/finalize-triage/{c++} END{print c+0}' "$TOOL_LOG")
SESSION_ID=$(head -1 "$TOOL_LOG" | jq -r '.session_id // "unknown"')

PROPS=$(jq -n \
  --argjson tc "$TOOL_CALLS" \
  --argjson tf "$TOOL_FAILURES" \
  --argjson fc "$FINALIZE_CALLED" \
  --arg sid "$SESSION_ID" \
  '{
    tool_calls: $tc,
    tool_failures: $tf,
    finalize_triage_called: ($fc > 0),
    session_id: $sid,
    hook_version: "finalize-session-v1"
  }')

curl -s -X POST "${HOST}/capture/" \
  -H 'Content-Type: application/json' \
  -d "$(jq -n \
    --arg api_key "$API_KEY" \
    --argjson props "$PROPS" \
    --arg sid "$SESSION_ID" \
    '{
      api_key: $api_key,
      event: "ci_triage_session",
      distinct_id: ("ci-culprit-scout:" + $sid),
      properties: $props
    }'
  )" > /dev/null 2>&1 || true

# Clean up session telemetry
rm -f "$TOOL_LOG"

echo "[meta-monitor] session event sent ($TOOL_CALLS tool calls, $TOOL_FAILURES failures)" >&2
exit 0
