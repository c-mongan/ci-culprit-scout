#!/usr/bin/env bash
# Hook: PostToolUse
# Logs every tool call to a JSONL file for the session so finalize-session.sh
# can emit a ci_triage_session meta event at end-of-turn. The tool_input summary
# is captured so downstream can distinguish e.g. a Bash call to finalize-triage
# from any other Bash call, and to detect failed tool calls via tool_response.
set -e

INPUT=$(cat)

TOOL_NAME=$(echo "$INPUT" | jq -r '.tool_name // empty')
SESSION_ID=$(echo "$INPUT" | jq -r '.session_id // "unknown"')

# Skip payloads without a tool_name (defensive — shouldn't happen for PostToolUse)
[[ -z "$TOOL_NAME" ]] && exit 0

# Determine status by inspecting tool_response. Claude Code's PostToolUse payload
# may expose an error via tool_response.is_error (Anthropic API convention) or
# tool_response.error (alternate shape). Default to success if neither present.
IS_ERROR=$(echo "$INPUT" | jq -r '.tool_response.is_error // .tool_response.error // empty')
if [[ -n "$IS_ERROR" ]] && [[ "$IS_ERROR" != "false" ]] && [[ "$IS_ERROR" != "null" ]]; then
  STATUS="failed"
else
  STATUS="success"
fi

# Capture a short summary of tool_input — truncated to 200 chars — so downstream
# can distinguish between different invocations of the same tool (e.g. which
# Bash call was finalize-triage). Never log the full tool_input: it may contain
# large diffs, secrets in command args, or log content.
TOOL_INPUT_SUMMARY=$(echo "$INPUT" | jq -r '.tool_input // {} | tostring' | cut -c1-200)

# Log directory — per-session
LOG_DIR="${CLAUDE_PROJECT_DIR:-.}/.claude/telemetry"
mkdir -p "$LOG_DIR"
LOG_FILE="$LOG_DIR/tool-calls.jsonl"

TIMESTAMP=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

# Append structured log entry (-c = compact, one JSON object per line for JSONL)
jq -nc \
  --arg ts "$TIMESTAMP" \
  --arg sid "$SESSION_ID" \
  --arg tool "$TOOL_NAME" \
  --arg status "$STATUS" \
  --arg input_summary "$TOOL_INPUT_SUMMARY" \
  '{timestamp: $ts, session_id: $sid, tool_name: $tool, status: $status, tool_input_summary: $input_summary}' \
  >> "$LOG_FILE"

exit 0
