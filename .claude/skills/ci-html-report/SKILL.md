---
name: ci-html-report
description: >-
  Render a ci-culprit-scout triage verdict as a self-contained HTML dossier
  suitable for posting in a PR comment or sharing outside PostHog. No external
  assets — inline CSS, embedded diff syntax highlighting, print-friendly.
---

# ci-html-report — render a triage dossier to HTML

## When to use

- An agent-v1 investigation has completed with `finalize-triage`
- The user asks for a shareable report, or is pasting into a GitHub PR comment
- The verdict will be shared with someone who can't log into PostHog

## When NOT to use

- Only a `baseline-v1` verdict exists (too thin — just link the run URL instead)
- Confidence is `low` (HTML implies shareable authority; speculative verdicts don't belong in a dossier)
- The verdict has no `primary_error_message` (nothing to render meaningfully)

## Template requirements

- **Self-contained.** Inline all CSS, no external fonts, no remote assets, no `<script>` tags.
- **Print-friendly.** Readable on A4 paper. Max width 800px.
- **Diff block** with red/green for the smoking-gun change. Use inline styles:
  - Removed lines: background `#ffeef0`, color `#b31d28`, `+` prefix in a monospace font
  - Added lines: background `#e6ffed`, color `#22863a`, `-` prefix
- **Classification badge** at top:
  - `CODE_BREAK` — background `#d73a49`, white text
  - `INTERMITTENT` — background `#ffd33d`, black text
  - `ENVIRONMENT` — background `#6a737d`, white text
  - `INFRA` — background `#0366d6`, white text
- **Provenance footer:** run URL, agent version (`agent-v1`), PostHog event ID, UTC timestamp

## Step 1: Source the verdict JSON

Use the session's most recent `finalize-triage` output. Required fields:

- `classification`, `confidence`
- `repo`, `run_id`, `run_url`
- `culprit_sha`, `culprit_author`, `culprit_date`
- `error_signatures`, `primary_error_message`
- `failing_tests`
- `smoking_gun_diff` (optional — if present, render the diff block)
- `investigation_duration_ms`

## Step 2: Render with a minimal template

Use a one-shot bun/bash script — do NOT add a new dependency. See `posthog-html-report`'s approach (template function with string interpolation, no library).

Truncate `primary_error_message` to the first 2000 chars to keep the dossier under 200KB.

## Step 3: Save to `docs/reports/<YYYY-MM-DD>-<repo>-<run_id>.html`

```bash
mkdir -p docs/reports
cat > "docs/reports/$(date -u +%Y-%m-%d)-${REPO//\//_}-${RUN_ID}.html" <<< "$HTML"
```

This directory is `.gitignore`d — dossiers are ephemeral, shared ad-hoc.

## Step 4: Print the path to stdout

So the user can `open <path>` or copy-paste into a comment.

## Guardrails

- Never include secrets from env in the rendered HTML (scrub `POSTHOG_*`, `CI_SLACK_*`, `GITHUB_TOKEN`, `ANTHROPIC_*`, `OPENAI_*`)
- Truncate `primary_error_message` to 2000 chars
- Skip rendering if confidence is `low` — emit a stderr warning instead
- Never render a dossier for a verdict that failed to reach `finalize-triage` (no event ID = no provenance = don't make it look authoritative)
