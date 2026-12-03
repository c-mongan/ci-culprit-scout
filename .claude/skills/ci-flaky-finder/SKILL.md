---
name: ci-flaky-finder
description: Find flaky tests in any repo by analyzing CI history for mixed pass/fail patterns. Use when asked to "find flaky tests", "which tests are unreliable", "what's flaky in CI", or "identify intermittent failures". Uses GitHub API to check recent run history -- no PostHog required.
context: fork
agent: ci-culprit-scout
allowed-tools: Bash, Read, Grep, Glob
---

# CI Flaky Finder

Scan a repo's CI history to find workflows and jobs with mixed pass/fail patterns. Identify the flakiest tests, calculate failure rates, and suggest which tests to investigate.

## Workflow

### Step 1: Discover Workflows with Mixed Results

```bash
# Get all completed runs on the default branch, grouped by workflow
gh api "repos/{owner}/{repo}/actions/runs?branch={branch}&per_page=100&status=completed" \
  --jq '[.workflow_runs[] | {name, conclusion}]
    | group_by(.name)
    | map(select(length > 3))
    | map({
        name: .[0].name,
        total: length,
        conclusions: (map(.conclusion) | group_by(.) | map({(.[0]): length}) | add)
      })'
```

**What to look for:**
- Workflows where `conclusions` has BOTH `success` AND `failure` counts
- Ignore workflows that are 100% success or 100% failure (those are stable or broken, not flaky)
- Ignore `skipped`, `cancelled`, `action_required` -- they are noise

### Step 2: Calculate Failure Rates

For each workflow with mixed results:

```bash
# Get the pass/fail sequence to see the pattern
gh api "repos/{owner}/{repo}/actions/runs?branch={branch}&per_page=50&status=completed" \
  --jq '[.workflow_runs[]
    | select(.name == "{workflow_name}" and .conclusion != "cancelled" and .conclusion != "skipped")
    | {conclusion, date: (.created_at | split("T")[0])}]'
```

**Failure rate calculation:**
```
failure_rate = failures / (successes + failures)
```

**Classification:**
| Rate | Classification | Action |
|------|---------------|--------|
| 0% | Stable | No action needed |
| 1-5% | Rare flake | Monitor, not urgent |
| 5-15% | Occasional flake | Investigate when time allows |
| 15-40% | Frequent flake | Investigate soon -- affecting developer productivity |
| 40-60% | Very flaky | Investigate immediately -- CI is unreliable |
| 60-90% | Mostly broken | Likely a real bug, not flakiness |
| 90-100% | Broken | Not flaky -- consistently failing, likely a code/config break |

### Step 3: Identify the Flakiest Jobs

If a workflow has multiple jobs, drill into job-level data:

```bash
# Get jobs for a specific failed run
gh api "repos/{owner}/{repo}/actions/runs/{run_id}/jobs" \
  --jq '[.jobs[] | {name, conclusion, started_at, completed_at}]'
```

Compare failed jobs across multiple failed runs to find which specific job fails most often.

### Step 4: Download and Analyze a Failed Run

```bash
# Download logs from a failed run
gh api "repos/{owner}/{repo}/actions/runs/{failed_run_id}/logs" > /tmp/ci-logs.zip
unzip -o /tmp/ci-logs.zip -d /tmp/ci-logs/

# Find the failed job log
for f in /tmp/ci-logs/*.txt; do
  if grep -ql "##\[error\]\|FAIL\|FAILED" "$f" 2>/dev/null; then
    echo "$(basename "$f")"
  fi
done
```

Then run through the triage scripts:

```bash
# Extract step structure + errors
cat /tmp/ci-logs/{failed_job}.txt | bun .claude/skills/ci-culprit-scout/scripts/parse-logs.ts

# Check errors against infra patterns
echo '["error message 1", "error message 2"]' | bun .claude/skills/ci-culprit-scout/scripts/collect-signals.ts
```

### Step 5: Generate the Flaky Test Report

Report format:

```markdown
## Flaky CI Report for {owner}/{repo}

### Summary
- **Branch:** {branch}
- **Period:** Last {N} runs
- **Flakiest workflow:** {name} ({rate}% failure rate)

### Workflows with Mixed Results

| Workflow | Total Runs | Failures | Rate | Pattern |
|----------|-----------|----------|------|---------|
| {name} | {total} | {failures} | {rate}% | S,S,F,S,F,S |

### Most Common Failure Modes

1. **{error_type}** -- {description}
   - Affected workflow: {workflow}
   - Infra pattern match: {yes/no} ({category})
   - Recommendation: {fix suggestion}

### Recommended Actions

1. {Most impactful action first}
2. {Next action}
```

## Common Flaky Failure Modes

### Infrastructure (auto-detectable by infra patterns)
- **DNS resolution failures** -- "Could not resolve host" (transient GitHub Actions runner issue)
- **Docker rate limits** -- "toomanyrequests" (especially on public repos without auth)
- **OOM kills** -- "Killed" / "out of memory" (runner resource contention)
- **Disk full** -- "No space left on device"

### Test Flakiness (requires LLM reasoning)
- **Race conditions** -- Element not found, timeout waiting for condition
- **Port conflicts** -- Address already in use
- **Timing-dependent** -- Sleep-based waits, animation timing
- **External service dependency** -- HTTP 502/503 from upstream APIs
- **Resource contention** -- Database locks, file locks

### CI Pipeline Issues
- **Artifact timing** -- Upstream workflow didn't finish before downstream started
- **Cache misses** -- Sporadic cache restore failures
- **Runner variance** -- Different runner hardware causing timing differences

## Tips

- **Quick scan:** The Step 1 command gives you a full picture in one API call
- **Compare with main:** If the same tests fail on PRs too, it's probably flaky (not the PR's fault)
- **Check if there's a `@flaky` or `@skip` tag:** Many repos already track known flaky tests
- **Look for retry mechanisms:** Bazel's `--flaky_test_attempts`, pytest's `--rerun`, Jest's `--retries` -- if they're configured, flakiness is known
