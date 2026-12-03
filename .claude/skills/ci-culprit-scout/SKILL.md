---
name: ci-culprit-scout
description: Use when a specific CI build has FAILED and needs triage — classify the failure, find the culprit commit, suggest a fix. Triggers: 'CI is broken', 'the build failed', 'why did this fail', 'triage this', pasting CI logs or GitHub Actions URLs. For trends and historical analysis, use /ci-health instead.
context: fork
agent: ci-culprit-scout
allowed-tools: Bash, Read, Grep, Glob, WebSearch, WebFetch, mcp__posthog__query-run, mcp__posthog__query-generate-hogql-from-question, mcp__posthog__annotation-create
---

# CI Culprit Scout — Triage Workflow

This skill works in two modes:

- **GitHub-only baseline**: fetch logs, retry history, and diffs directly from GitHub. This is always available.
- **PostHog-enhanced**: use PostHog logs/history first when configured, but always fall back to GitHub if PostHog is missing or unavailable.

## Scripts

All at `${CLAUDE_SKILL_DIR}/scripts/`. Run via `bun run <path>`.

### Primary Investigation Tools

| Script | Input | Output |
|--------|-------|--------|
| `get-failed-run-context.ts` | `{"repo","runId","jobNameFilter?"}` on stdin | One investigation-oriented payload with failed jobs, parsed errors, infra signals, and cross-job summary |
| `query-ci-history.ts` | `{"queryType", ...}` on stdin | Semantic history/memory queries: recent failures, job history, last green, error history |
| `collect-intermittent-signals.ts` | `{"repo","runId","jobName","currentErrors",...}` on stdin | Bundled retry + recurring-error + job-history evidence |
| `extract-commit-data.ts` | `{commits[], commitFilesBySha?, error}` JSON on stdin | `{commits[{sha, author, message, signals}], note}` |
| `deep-diff.ts` | `<owner/repo> <file> <base_sha> <head_sha>` args | Full file diff with version change detection |
| `finalize-triage.ts` | Final triage JSON on stdin, including `primaryError` when known | Markdown report to stdout + best-effort `agent-v1` PostHog recording |

### Raw Log Entry Point

| Script | Input | Output |
|--------|-------|--------|
| `parse-logs.ts` | Raw CI log on stdin | `{summary, rawLineCount, steps[], failedSteps[], errors[], errorContexts[], failedStepOutputs[]}` |

### Internal Helpers / Automation Plumbing

| Script | Input | Output |
|--------|-------|--------|
| `collect-signals.ts` | JSON array of error strings on stdin | `{infraMatches[], unmatchedErrors[], note}` |
| `deep-logs.ts` | `<owner/repo> <run_id> [job_filter]` args | Low-level failed job logs with PostHog-first/GitHub-fallback retrieval |
| `record-triage-to-posthog.ts` | Final triage JSON on stdin | Best-effort `ci-failure-analysis` capture when PostHog is configured |
| `check-retry.ts` | args / stdin | Retry-state helper for intermittent detection |
| `check-error-history.ts` | args / stdin | Recurring error-signature helper |
| `check-job-history.ts` | args / stdin | PostHog-backed job history helper |
| `posthog-query.ts` | args / stdin | Transport/auth wrapper for PostHog queries |
| `../../scripts/ci/auto-triage-to-posthog.ts` | args / stdin | Deterministic `baseline-v1` — called by GitHub Action, not coding agent |
| `../../scripts/ci/ship-job-log-to-posthog.ts` | args / stdin | OTLP log shipping — called by GitHub Action, not coding agent |

## Tool Model

Treat this as a small investigation toolkit, not a rigid pipeline.

For run-based triage, prefer these six tools:

1. `get_failed_run_context`
   - Question answered: "What failed, where, and how many jobs are involved?"
2. `query_ci_history`
   - Question answered: "What does memory say about this repo/job/error?"
3. `get_intermittent_signals`
   - Question answered: "Is this likely flaky or persistent?"
4. `get_commit_signals`
   - Question answered: "Which commits look relevant to this failure?"
5. `get_full_diff`
   - Question answered: "Show me the actual code change behind this hypothesis."
6. `finalize_triage`
   - Question answered: "Write up and record the final verdict."

`parse-logs.ts` is a separate raw-log entrypoint when the user pastes log text directly instead of giving you a GitHub run.

## Default Investigation Loop

Use the minimum number of tools needed. The model should choose investigation order based on the evidence it sees.

### 1. Get failed run context first

```bash
echo '{"repo":"owner/repo","runId":12345,"jobNameFilter":"Backend Tests"}' \
  | bun run ${CLAUDE_SKILL_DIR}/scripts/get-failed-run-context.ts
```

This is the default entrypoint for GitHub-run triage. It wraps PostHog-first/GitHub-fallback log retrieval and returns:

- failed jobs
- parsed errors
- failed steps
- infra signals
- per-job error signatures
- cross-job summary (`focus_single_job`, `investigate_shared_root_cause`, `investigate_jobs_independently`)

If the user only pasted raw logs, skip this and use:

```bash
echo '<log_content>' | bun run ${CLAUDE_SKILL_DIR}/scripts/parse-logs.ts
```

### 2. Query history only when it will change the decision

Use semantic history queries, not raw PostHog plumbing.

```bash
echo '{"queryType":"recent_failures","repo":"owner/repo","hoursBack":24}' \
  | bun run ${CLAUDE_SKILL_DIR}/scripts/query-ci-history.ts

echo '{"queryType":"job_history","repo":"owner/repo","jobName":"Backend Tests","branch":"refs/heads/main","workflowName":"CI"}' \
  | bun run ${CLAUDE_SKILL_DIR}/scripts/query-ci-history.ts

echo '{"queryType":"last_green","repo":"owner/repo","jobName":"Backend Tests","branch":"refs/heads/main"}' \
  | bun run ${CLAUDE_SKILL_DIR}/scripts/query-ci-history.ts

echo '{"queryType":"error_history","repo":"owner/repo","jobName":"Backend Tests","currentErrors":["..."],"currentRunId":12345}' \
  | bun run ${CLAUDE_SKILL_DIR}/scripts/query-ci-history.ts
```

Use `query_ci_history` when you need memory:

- recent failures in this repo
- job streaks / failure rate
- last green SHA
- recurring error-signature history

PostHog is optional. The helper hides the storage/query details and falls back where appropriate.

### 3. Bundle intermittent evidence before guessing

```bash
echo '{"repo":"owner/repo","runId":12345,"jobName":"Backend Tests","currentErrors":["error text"],"branch":"refs/heads/main","workflowName":"CI"}' \
  | bun run ${CLAUDE_SKILL_DIR}/scripts/collect-intermittent-signals.ts
```

This is the preferred intermittent/flakiness tool. It already bundles:

- retry outcome on the same SHA
- recurring error-signature history
- PostHog `ci-metrics-job` history for the specific job

Do not separately call `check-retry.ts`, `check-error-history.ts`, and `check-job-history.ts` unless you have a very specific reason.

### 4. Investigate commits and diffs when code-break is plausible

Always inspect commit evidence before concluding `code-break`. A flaky-looking symptom can still be introduced by a code change.

Find the likely suspect range:

```bash
gh api "repos/{owner}/{repo}/actions/runs?status=success&branch={branch}&per_page=1" \
  --jq '.workflow_runs[0].head_sha'

gh api "repos/{owner}/{repo}/compare/{green_sha}...{red_sha}" \
  --jq '{total_commits, commits: [.commits[] | {sha: .sha[:8], author: .commit.author.name, message: .commit.message[:80]}]}'
```

Then rank commit relevance:

```bash
echo '{"commits": [...], "commitFilesBySha": {"abc1234": [...]}, "error": {"message": "...", "filePaths": ["src/core/runtime.ts"]}}' \
  | bun run ${CLAUDE_SKILL_DIR}/scripts/extract-commit-data.ts
```

Use the overlap categories as a search filter:

- `STRONG_MATCH` → read first
- `DIRECTORY_MATCH` → read if strong matches do not explain the failure
- `NO_MATCH` → deprioritize, but do not assume innocence

Read actual diffs before deciding:

```bash
bun run ${CLAUDE_SKILL_DIR}/scripts/deep-diff.ts {owner/repo} {suspect_file} {green_sha} {red_sha}
```

Root-cause trace:

1. Symptom: what failed?
2. Immediate cause: what produced the wrong value/state?
3. What changed: does the diff touch that path?
4. How it changed: what behavior was altered?
5. Root cause: did the change break the contract the test relies on?

## Classification Rules

Use multiple signals together. Never classify from one clue.

| Signal | Points to code break | Points to intermittent |
|--------|----------------------|------------------------|
| Retry passed | — | Same SHA passed on retry |
| Error signature history | New error, never seen before | Same error on multiple commits |
| Diff content | Diff plausibly explains failure | Diff unrelated to failure |
| Job history | Only fails on this commit/range | Mixed pass/fail across many commits |
| Error pattern | Assertion, type error, compile error | Timeout, connection refused, race-like symptom |

Important rules:

1. Diff relevance narrows search. The diff itself is what proves causality.
2. A race condition introduced by a commit is still a `code-break`.
3. "Passed before and after" is not proof of flakiness until you check the SHAs.
4. If signals conflict, say so and lower confidence.
5. If you cannot support the final verdict with multiple signals, say `unknown` or recommend retry / deeper investigation rather than pretending certainty.

## Reporting

When you have the final structured verdict:

```bash
echo '<final_triage_json>' \
  | bun run ${CLAUDE_SKILL_DIR}/scripts/finalize-triage.ts
```

This:

- prints the markdown report for the user
- records the final verdict as `agent-v1` when PostHog is configured
- records the agent-picked `primaryError` in both the verdict event and PostHog Error Tracking when provided

Recording is best effort and should never block the investigation result.

## Related Skills

See also: /ci-health for trends, /ci-instrument to set up PostHog, /ci-eval to benchmark accuracy
