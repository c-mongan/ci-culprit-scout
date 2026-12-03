---
name: ci-escalation
description: >-
  When a systemic CI failure pattern is detected (same error signature recurring
  across many repos/branches over days), generate a structured escalation brief
  for the platform team instead of emitting more per-run verdict noise.
---

# ci-escalation — systemic infra failure brief

## When to use

Trigger when `query_ci_history` (agent-v1's HogQL recurrence query) returns:

- The same `error_signature` (normalized hash from `error-signature.ts`) AND
- ≥20 occurrences in the last 7 days AND
- Across ≥3 distinct repos OR ≥5 distinct branches AND
- Not already escalated in the last 48 hours (check for recent `ci_escalation` events in PostHog)

## When NOT to use

- `classification: "CODE_BREAK"` — these are per-PR, not systemic. The `ci-ship-fix` skill handles them.
- `confidence: "medium"` or lower — escalation implies authority; don't escalate guesses.
- Occurrence count between 5 and 19 — log as a tracked signature, but don't escalate yet.
- A prior `ci_escalation` event for the same signature exists within the last 48 hours.

## Step 1: Gather the pattern evidence

From PostHog (HogQL):

- Total occurrences in window
- First seen / last seen timestamps
- Distinct repos affected (top 10)
- Distinct branches affected (top 10)
- Distinct jobs/workflows affected
- Typical duration of the failure (if logged)

## Step 2: Infer the suggested owner

Map the error pattern to a platform team. Examples (customize for your org):

| Pattern | Likely owner |
|---|---|
| Docker pull failures, runner OOM, disk space | CI platform team |
| Network timeouts to specific hosts | Networking team |
| GitHub Actions runner deprecations | CI platform team |
| Secret decryption failures | Security / secrets team |
| Language-specific toolchain issues (Bun, Node, Python, Go) | Language platform owners |

If unsure, default to "CI platform team" and surface the uncertainty in the brief.

## Step 3: Draft the escalation brief

Output this structure (Markdown, ready to paste into a ticket or Slack post). Note the outer fence uses 4 backticks so the nested error-message block stays inside it:

````markdown
## CI escalation: <short pattern description>

**Error signature:** `<sha256-prefix>`
**Blast radius:** <occurrences> failures across <repo count> repos, <branch count> branches in <days>
**First seen:** <YYYY-MM-DD HH:MM UTC>
**Last seen:** <YYYY-MM-DD HH:MM UTC>
**Suggested owner:** <team>
**Primary error:**

```
<first 500 chars of primary_error_message>
```

### Affected repos (top 10)
<bulleted list with occurrence counts>

### Affected branches (top 10)
<bulleted list>

### Historical context
<HogQL findings: is this new, escalating, seasonal, tied to a deploy?>

### Evidence
- PostHog dashboard: <dashboard_url>
- Sample run URLs (first 3 and last 3)
````

## Step 4: Emit a `ci_escalation` PostHog event

Record the escalation so:
- Duplicate escalations within 48 hours are suppressed
- The dashboard can track which patterns got escalated vs silenced

Properties: `error_signature`, `occurrence_count`, `repo_count`, `branch_count`, `suggested_owner`, `window_days`.

## Guardrails

- Never escalate CODE_BREAK verdicts — those are per-PR issues, not systemic
- Never escalate without querying PostHog for prior escalations of the same signature
- Never guess at an owner — if the pattern doesn't match the table, say "unclear owner" in the brief
- Never escalate with fewer than 20 occurrences — below that, the signal is too weak
- Never include full stack traces in the brief — link to the dashboard instead; the brief is a trigger, not a report
