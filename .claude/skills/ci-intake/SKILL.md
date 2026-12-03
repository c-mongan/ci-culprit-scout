---
name: ci-intake
description: >-
  Normalize a raw CI triage request (run URL, PR number, log paste, webhook
  payload) into structured investigation input before the 6-tool agent-v1
  investigation begins. Acts as a pre-pass that routes and classifies.
---

# ci-intake — structured pre-investigation normalization

## When to use

Run this **before** the 6-tool investigation (`get-failed-run-context`, etc.) whenever the input is one of:

- A GitHub Actions run URL pasted in chat
- A PR number (e.g., "why is CI broken on #482?")
- A log paste (developer dumps their terminal)
- A webhook payload (JSON from a GitHub Actions webhook)
- A freeform complaint ("CI is broken again")

## When NOT to use

- The input is already a structured verdict (skip intake, go straight to reporting skills)
- The request is purely informational ("how does ci-culprit-scout work?") — not a triage request
- The investigation is already in progress — intake is a one-shot pre-pass, not a mid-flow tool

## Extract

Normalize into this JSON shape:

```json
{
  "ci_system": "github_actions | gitlab_ci | circleci | jenkins | other",
  "repo": "owner/name",
  "run_id": "12345678 or null",
  "pr_number": 482 or null,
  "trigger": "pull_request | push | schedule | workflow_dispatch | manual",
  "branch": "feat/whatever or null",
  "sha": "abc123 or null",
  "user_stated_symptom": "one-line summary of what the user said went wrong",
  "has_pr": true,
  "log_available": true,
  "urgency": "blocking | recurring | first_occurrence | curiosity"
}
```

## Classification table

Ask clarifying questions if the urgency isn't obvious. Classify into one of:

| Urgency | Signal words | How it shapes investigation |
|---|---|---|
| **blocking** | "blocking merge", "release is stuck", "can't ship" | Require `confidence: "high"` before suggesting action; skip speculative lanes |
| **recurring** | "flaky again", "this test has been bad for weeks", "every time we push" | Prioritize `query_ci_history` early; lean toward INTERMITTENT classification |
| **first_occurrence** | "this just started", "used to work", "since <date>" | Prioritize `deep-diff` + `get_commit_signals`; lean toward CODE_BREAK lane |
| **curiosity** | "wondering why", "just looking at this", "noticed that" | Light-touch; don't escalate or draft PRs; stop at classification |

When in doubt, lean toward **first_occurrence** — it's the most common and triggers the deepest investigation.

## Supported CI system detection

Infer `ci_system` from the input:

- URL starts with `https://github.com/` and contains `/actions/runs/` → `github_actions`
- URL contains `/pipelines/` or `gitlab` → `gitlab_ci`
- URL contains `circleci.com` → `circleci`
- URL contains `jenkins` or `/job/` → `jenkins`
- Paste with `##[error]` markers → `github_actions`
- Paste with `[INFO]` / `[FAILURE]` timestamped lines → likely `jenkins` or `gitlab_ci`
- Unknown → `other` and prompt the user to confirm

## Step 1: Extract the structured fields

Parse the input. If a field is missing and knowable via GitHub API (using `gh` CLI), fetch it now. If a field is missing and not knowable, leave it `null` — don't guess.

## Step 2: Fill in the classification

Match signal words against the urgency table. If none match, default to `first_occurrence`.

## Step 3: Verify log availability

Quick check: does PostHog Logs already have this run? (HogQL query on `ci-failure-analysis` events for matching `run_id`.) If yes, set `log_available: true` and the primary source is PostHog. If no, the primary source is the GitHub API.

## Step 4: Emit the normalized JSON

Pipe this to the agent-v1 workflow as the input to `get-failed-run-context`. The 6-tool investigation reads the structured fields directly instead of re-parsing the raw input.

## Guardrails

- Never guess at `repo` or `sha` — only emit values you've verified via URL parsing or API
- Never infer urgency from a missing signal — default to `first_occurrence`
- Never skip the PostHog-logs check in Step 3 — it determines which source the investigation pulls from
- Never emit partial JSON — if a required field can't be filled, surface the gap and ask the user
