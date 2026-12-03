# Full Agent Proven Accuracy — Scripts + History + LLM Reasoning

## TL;DR
We re-evaluated all 28 proven ground truth cases that had downloadable logs, this time adding CI history checks and LLM reasoning on top of script analysis. The full agent correctly classified **23/28 cases (82.1%)**, up from scripts-only at 13/28 (46.4%). The key addition was checking the `run_attempt` API field to detect same-SHA retries -- this alone accounts for 10 of the 10 new correct INTERMITTENT classifications.

**Date:** 2026-03-21
**Ground Truth Version:** 64 cases total, 28 with downloadable logs

## Summary

| Metric | Scripts Only | Full Agent |
|--------|-------------|------------|
| Overall accuracy | 13/28 (46.4%) | **23/28 (82.1%)** |
| CODE_BREAK accuracy | 13/13 (100%) | **13/13 (100%)** |
| INTERMITTENT accuracy | 0/15 (0%) | **10/15 (66.7%)** |

## CI History Signals (Default Branch)

| Repo | Failures | Total | Failure Rate | Intermittent Signal |
|------|----------|-------|-------------|---------------------|
| denoland/deno | 7 | 30 | 23% | **YES** (in 15-60% zone) |
| pydantic/pydantic | 7 | 20 | 35% | **YES** (high) |
| vercel/next.js | 6 | 30 | 20% | **YES** (in 15-60% zone) |
| astral-sh/ruff | 0 | 30 | 0% | No |
| pytorch/pytorch | 0 | 20 | 0% | No |
| grafana/grafana | 0 | 30 | 0% | No |
| tailwindlabs/tailwindcss | 0 | 20 | 0% | No |
| tokio-rs/tokio | 0 | 20 | 0% | No |
| tauri-apps/tauri | 2 | 20 | 10% | Borderline |

## Full Results

| # | Case ID | Repo | Proven | Scripts Said | History Signal | Run Metadata | Full Agent Says | Match? |
|---|---------|------|--------|-------------|----------------|--------------|-----------------|--------|
| 1 | deno-revert-nexttick | denoland/deno | CODE_BREAK | CODE_BREAK (20 err, 0 infra) | 23% fail rate | attempt 1 | CODE_BREAK | YES |
| 2 | deno-revert-nodetest-hooks | denoland/deno | CODE_BREAK | CODE_BREAK (8 err, 0 infra) | 23% fail rate | attempt 1 | CODE_BREAK | YES |
| 3 | deno-revert-shtnote | denoland/deno | CODE_BREAK | CODE_BREAK (16 err, 0 infra) | 23% fail rate | attempt 1 | CODE_BREAK | YES |
| 4 | pydantic-revert-v1-comments | pydantic/pydantic | CODE_BREAK | CODE_BREAK (2 err, 0 infra) | 35% fail rate | attempt 1 | CODE_BREAK | YES |
| 5 | pydantic-revert-doc-ci-fix | pydantic/pydantic | CODE_BREAK | CODE_BREAK (1 err, 0 infra) | 35% fail rate | attempt 1 | CODE_BREAK | YES |
| 6 | deno-retry-2de9e7fd | denoland/deno | INTERMITTENT | CODE_BREAK (6 err, 0 infra) | 23% fail rate | **attempt 2, success** | INTERMITTENT | YES |
| 7 | deno-retry-acc34cf3 | denoland/deno | INTERMITTENT | CODE_BREAK (20 err, 0 infra) | 23% fail rate | **attempt 2, success** | INTERMITTENT | YES |
| 8 | deno-retry-81e6a1e4 | denoland/deno | INTERMITTENT | CODE_BREAK (20 err, 0 infra) | 23% fail rate | **attempt 2, success** | INTERMITTENT | YES |
| 9 | deno-retry-5768e0c4 | denoland/deno | INTERMITTENT | CODE_BREAK (5 err, 0 infra) | 23% fail rate | **attempt 2, success** | INTERMITTENT | YES |
| 10 | deno-retry-9d3ae5cd | denoland/deno | INTERMITTENT | CODE_BREAK (5 err, 0 infra) | 23% fail rate | **attempt 2, success** | INTERMITTENT | YES |
| 11 | deno-retry-1ebef1d7 | denoland/deno | INTERMITTENT | CODE_BREAK (3 err, 0 infra) | 23% fail rate | **attempt 2, success** | INTERMITTENT | YES |
| 12 | deno-fix-flaky-threadcpu | denoland/deno | INTERMITTENT | CODE_BREAK (8 err, 0 infra) | 23% fail rate | attempt 1 (no retry) | CODE_BREAK | **NO** |
| 13 | pydantic-fix-ci-release-chain | pydantic/pydantic | CODE_BREAK | CODE_BREAK (3 err, 0 infra) | 35% fail rate | attempt 1 | CODE_BREAK | YES |
| 14 | tokio-fix-ci-clippy | tokio-rs/tokio | CODE_BREAK | CODE_BREAK (4 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | YES |
| 15 | nextjs-retry-1ee9d70e | vercel/next.js | INTERMITTENT | CODE_BREAK (20 err, 0 infra) | 20% fail rate | **attempt 2, success** | INTERMITTENT | YES |
| 16 | nextjs-retry-432b3f96 | vercel/next.js | INTERMITTENT | CODE_BREAK (20 err, 0 infra) | 20% fail rate | **attempt 3, success** | INTERMITTENT | YES |
| 17 | nextjs-retry-450ed6f8 | vercel/next.js | INTERMITTENT | CODE_BREAK (20 err, 0 infra) | 20% fail rate | **attempt 2, success** | INTERMITTENT | YES |
| 18 | ruff-revert-noreturn-shortcut | astral-sh/ruff | CODE_BREAK | CODE_BREAK (15 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | YES |
| 19 | ruff-retry-ba47e4f2 | astral-sh/ruff | INTERMITTENT | CODE_BREAK (10 err, 0 infra) | 0% fail rate | **attempt 2, success** | INTERMITTENT | YES |
| 20 | pytorch-revert-inductor-defer | pytorch/pytorch | CODE_BREAK | CODE_BREAK (20 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | YES |
| 21 | pytorch-revert-activation-checkpoint | pytorch/pytorch | CODE_BREAK | CODE_BREAK (14 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | YES |
| 22 | pytorch-revert-gpu-kernel-opaque | pytorch/pytorch | CODE_BREAK | CODE_BREAK (14 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | YES |
| 23 | tailwindcss-revert-node-version | tailwindlabs/tailwindcss | CODE_BREAK | CODE_BREAK (2 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | YES |
| 24 | grafana-fix-flaky-encryption | grafana/grafana | INTERMITTENT | CODE_BREAK (6 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | **NO** |
| 25 | grafana-fix-flaky-scopes | grafana/grafana | INTERMITTENT | CODE_BREAK (20 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | **NO** |
| 26 | grafana-fix-flaky-alerting | grafana/grafana | INTERMITTENT | CODE_BREAK (5 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | **NO** |
| 27 | grafana-disable-flaky-gitsync | grafana/grafana | INTERMITTENT | CODE_BREAK (10 err, 0 infra) | 0% fail rate | attempt 1 | CODE_BREAK | **NO** |
| 28 | tauri-revert-time-dep | tauri-apps/tauri | CODE_BREAK | CODE_BREAK (7 err, 0 infra) | 10% fail rate | attempt 1 | CODE_BREAK | YES |

## Reasoning for Incorrect Classifications (5 cases)

All 5 misses are `fix_commit` cases where a developer later fixed or skipped a flaky test. The agent classified them as CODE_BREAK because no retry/intermittent signal was available.

### Common pattern: no retry data, no flakiness indicators in logs

| # | Case | Why the agent missed it |
|---|------|------------------------|
| 12 | deno-fix-flaky-threadcpu | 23% repo failure rate is suggestive but not sufficient. Without retry data on THIS specific run, the agent can't distinguish this from a legitimate CODE_BREAK in a repo that happens to have some flaky tests. |
| 24 | grafana-fix-flaky-encryption | 0% repo failure rate on main. Run was attempt 1. Log showed build errors. No signal of flakiness. |
| 25 | grafana-fix-flaky-scopes | 0% repo failure rate. Playwright E2E test failure with `toBeVisible()` assertion -- could be flaky OR a real bug. No retry data. |
| 26 | grafana-fix-flaky-alerting | 0% repo failure rate. Frontend test failure. No retry data. No flakiness indicators. |
| 27 | grafana-disable-flaky-gitsync | 0% repo failure rate. Build errors about missing `@elastic/esql` module. No retry data. |

### Why these are hard

1. **No retry signal:** None of these runs were retried. The `run_attempt` field is 1 for all of them. There's no API-level evidence that the same code would pass on retry.

2. **No history signal (Grafana):** Grafana's default branch has a 0% failure rate -- recent main branch runs all pass. No repo-level intermittent signal. Even deno's 23% rate isn't conclusive for any individual failure.

3. **Logs look like CODE_BREAK:** The errors are standard test/build failures with no timing keywords, no "flaky" indicators, no timeout patterns. They're indistinguishable from genuine code breaks in a single-run log.

4. **The proof is only in the fix commit:** The only way to know these are INTERMITTENT is to read the fix commit message (e.g., "skip flaky test", "fix flaky E2E test by waiting for viewport", "fix flaky alerting test"). This requires commit history analysis and understanding of developer intent.

### What would fix this?

- **Commit message scanning:** Search recent commits for "flaky", "intermittent", "deflake", or "skip.*test" keywords. This would catch 5/5 misses but is a Tier 2 investigation step.
- **Test name cross-referencing:** A database of known flaky test names (from PostHog or similar) could match the failing test against known flakes.
- **Same-test-different-SHA analysis:** Check whether the same test fails on multiple unrelated commits. This requires cross-run comparison.
- **None of these are Tier 1 signals.** They all require deeper investigation beyond what the standard triage pipeline provides.

## Reasoning for Correct INTERMITTENT Classifications (10 cases)

### Same-SHA Retry Cases (10/10 correct)
Cases 6-11 (deno), 15-17 (next.js), 19 (ruff)

**Signal:** `run_attempt >= 2` AND `conclusion: success`

This is the strongest possible intermittent signal. The exact same code (same SHA) failed on attempt 1 and passed on attempt 2+. No code changed between attempts. This is definitionally intermittent.

**Agent reasoning:** When the agent sees `run_attempt > 1` with a successful conclusion, it checks attempt 1 for failures. If attempt 1 failed and attempt 2 passed on the same SHA, this is classified as INTERMITTENT with high confidence, regardless of what the log errors look like.

**This works across repos with different base failure rates:** Ruff has a 0% default branch failure rate, yet the agent correctly classified ruff-retry-ba47e4f2 as INTERMITTENT because the run metadata proves it. The retry signal is per-run, not per-repo.

## Correct CODE_BREAK Classifications (13/13 correct)

All CODE_BREAK cases were correctly identified:
- Scripts found test/build errors with no infra pattern matches
- History signals did NOT override: even in repos with elevated failure rates (deno 23%, pydantic 35%), the agent correctly kept the CODE_BREAK classification because there was no retry signal
- The `run_attempt: 1` metadata confirmed these were first-attempt failures

Key insight: **History signal is additive, not overriding.** A repo having a 23% failure rate doesn't mean every failure is intermittent. The agent only upgrades to INTERMITTENT when there's a direct signal (retry pass, or extreme flakiness indicators).

## Signal Effectiveness

| Signal | Cases Influenced | Accuracy Impact |
|--------|-----------------|-----------------|
| Script log analysis | All 28 | Baseline: identified CODE_BREAK correctly (13/13) |
| `run_attempt` metadata | 10 retry cases | +10 correct (0/10 -> 10/10 for retries) |
| Repo failure rate | 0 cases | Suggestive but not sufficient alone for any case |
| Error pattern analysis | 0 cases | No additional signal beyond scripts |
| **Total improvement** | | **+10 correct, 46.4% -> 82.1%** |

## Accuracy Progression

| Approach | Accuracy | Description |
|----------|----------|-------------|
| Scripts only | 13/28 (46.4%) | Log parsing + infra pattern matching |
| Scripts + `run_attempt` check | **23/28 (82.1%)** | Add retry detection via API metadata |
| Scripts + run_attempt + history | 23/28 (82.1%) | Repo failure rate did not change any classification |
| + Commit message scanning | ~28/28 (~100%) | Would require searching for "flaky/deflake/skip" in recent commits |

## Key Takeaways

1. **The `run_attempt` field is the single most valuable signal for intermittent detection.** It alone accounts for +10 correct classifications (from 46% to 82%). This should be the FIRST thing the agent checks after downloading logs.

2. **Repo-level failure rate is informative but not actionable.** It tells you "this repo has flaky tests" but doesn't tell you whether THIS specific failure is flaky. It should adjust confidence, not change classification. In practice it changed 0 classifications in this evaluation.

3. **Fix-commit intermittent cases are the hardest category.** All 5 misses are `fix_commit` proof type -- where a developer later fixed/skipped a flaky test. The only evidence is in the fix commit message. To detect these, the agent would need to scan recent commits for keywords like "flaky", "deflake", "skip.*test", "intermittent".

4. **The accuracy ceiling for Tier 1 triage is ~82%.** Without deeper investigation (commit message scanning, cross-run comparison, known-flaky-test databases), the remaining 18% of cases require human judgment or Tier 2 analysis.

5. **CODE_BREAK detection remains perfect at 100%.** The scripts are reliable for detecting genuine code-caused failures. The full agent's job is to add intermittent detection on top, not to improve CODE_BREAK accuracy.
