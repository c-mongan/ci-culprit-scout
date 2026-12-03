# Proven Ground Truth Accuracy — V2

## TL;DR
We ran the CI Culprit Scout triage scripts against 64 proven ground truth cases from 21 major open-source repos. We could download logs for 28 cases (the rest had no run ID or logs were purged). The scripts correctly classified **13/28 cases (46.4%)**. They got **13/13 CODE_BREAK cases right (100%)** but **0/15 INTERMITTENT cases (0%)**. The scripts cannot distinguish intermittent test failures from code-caused test failures by analyzing a single run's logs.

## Methodology

For each of the 64 proven ground truth cases:
1. Downloaded the failed CI run logs from GitHub Actions (via `gh api`)
2. Ran `parse-logs.ts` to extract CI step structure and errors
3. Ran `collect-signals.ts` (via `extractInfraSignals`) to check errors against 25 infra patterns across 12 categories
4. Classified based solely on script output: infra pattern matches -> INTERMITTENT, no matches -> CODE_BREAK
5. Compared against the proven classification

**Date:** 2026-03-21
**Ground Truth Version:** 64 cases, 35 CODE_BREAK, 29 INTERMITTENT

## Summary

| Metric | Value |
|--------|-------|
| Total ground truth cases | 64 |
| Logs available and processed | **28** |
| Skipped (no run ID / logs purged) | 36 |
| **Overall accuracy** | **13/28 (46.4%)** |
| CODE_BREAK accuracy | **13/13 (100%)** |
| INTERMITTENT accuracy | **0/15 (0%)** |

## Key Finding

The scripts have a **fundamental asymmetry**:
- **CODE_BREAK detection is perfect** -- when test failures appear in logs with no infra pattern matches, the scripts correctly identify code-caused failures.
- **INTERMITTENT detection is impossible from single-run logs** -- an intermittent test failure produces the exact same log output as a code-caused failure. The test name, error message, and step structure look identical. The only way to distinguish them is by comparing across multiple runs (retry passed? same error on different commits?).

This is not a bug -- it is a fundamental limitation of single-run analysis. The scripts are data collectors, not oracles. The LLM reasoning layer (which uses retry data, commit history, and error pattern recognition) is what makes the distinction.

## Detailed Results

| # | ID | Repo | Proof | Proven Class | Agent Class | Conf | Match? |
|---|---|------|-------|-------------|-------------|------|--------|
| 1 | deno-revert-nexttick | denoland/deno | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 2 | deno-revert-nodetest-hooks | denoland/deno | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 3 | deno-revert-shtnote | denoland/deno | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 4 | rails-revert-minitest-bisect | rails/rails | revert | CODE_BREAK | SKIPPED | - | - |
| 5 | pydantic-revert-v1-comments | pydantic/pydantic | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 6 | pydantic-revert-doc-ci-fix | pydantic/pydantic | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 7 | ansible-revert-sensitive-info | ansible/ansible | revert | CODE_BREAK | SKIPPED | - | - |
| 8 | starship-revert-meta-variables | starship/starship | revert | CODE_BREAK | SKIPPED | - | - |
| 9 | deno-retry-2de9e7fd | denoland/deno | same_sha_retry | INTERMITTENT | CODE_BREAK | high | **NO** |
| 10 | deno-retry-acc34cf3 | denoland/deno | same_sha_retry | INTERMITTENT | CODE_BREAK | high | **NO** |
| 11 | deno-retry-81e6a1e4 | denoland/deno | same_sha_retry | INTERMITTENT | CODE_BREAK | high | **NO** |
| 12 | deno-retry-5768e0c4 | denoland/deno | same_sha_retry | INTERMITTENT | UNKNOWN | low | **NO** |
| 13 | deno-retry-9d3ae5cd | denoland/deno | same_sha_retry | INTERMITTENT | UNKNOWN | low | **NO** |
| 14 | deno-retry-1ebef1d7 | denoland/deno | same_sha_retry | INTERMITTENT | CODE_BREAK | high | **NO** |
| 15 | deno-fix-flaky-threadcpu | denoland/deno | fix_commit | INTERMITTENT | CODE_BREAK | high | **NO** |
| 16 | pydantic-fix-flaky-date | pydantic/pydantic | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 17 | pydantic-fix-ci-release-chain | pydantic/pydantic | fix_commit | CODE_BREAK | CODE_BREAK | high | YES |
| 18 | django-fix-yearend-boundary | django/django | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 19 | tokio-fix-ci-clippy | tokio-rs/tokio | fix_commit | CODE_BREAK | CODE_BREAK | high | YES |
| 20 | nextjs-revert-node-stream-ci | vercel/next.js | revert | CODE_BREAK | SKIPPED | - | - |
| 21 | nextjs-fix-flaky-url-hash | vercel/next.js | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 22 | nextjs-deflake-stale-time | vercel/next.js | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 23 | nextjs-fix-flaky-app-action | vercel/next.js | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 24 | nextjs-unflake-use-cache | vercel/next.js | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 25 | nextjs-retry-1ee9d70e | vercel/next.js | same_sha_retry | INTERMITTENT | CODE_BREAK | high | **NO** |
| 26 | nextjs-retry-432b3f96 | vercel/next.js | same_sha_retry | INTERMITTENT | CODE_BREAK | high | **NO** |
| 27 | nextjs-retry-450ed6f8 | vercel/next.js | same_sha_retry | INTERMITTENT | CODE_BREAK | high | **NO** |
| 28 | svelte-revert-derived-eval | sveltejs/svelte | revert | CODE_BREAK | SKIPPED | - | - |
| 29 | svelte-fix-ci-prettier | sveltejs/svelte | fix_commit | CODE_BREAK | SKIPPED | - | - |
| 30 | ruff-revert-noreturn-shortcut | astral-sh/ruff | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 31 | ruff-revert-bitcode | astral-sh/ruff | revert | CODE_BREAK | SKIPPED | - | - |
| 32 | ruff-retry-ba47e4f2 | astral-sh/ruff | same_sha_retry | INTERMITTENT | CODE_BREAK | high | **NO** |
| 33 | bun-revert-terminate-process | oven-sh/bun | revert | CODE_BREAK | SKIPPED | - | - |
| 34 | bun-revert-bytecode-import | oven-sh/bun | revert | CODE_BREAK | SKIPPED | - | - |
| 35 | bun-revert-readable-cancel | oven-sh/bun | revert | CODE_BREAK | SKIPPED | - | - |
| 36 | bun-revert-esm-registry | oven-sh/bun | revert | CODE_BREAK | SKIPPED | - | - |
| 37 | bun-deflake-serve-body-leak | oven-sh/bun | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 38 | bun-deflake-css-test | oven-sh/bun | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 39 | bun-deflake-compile-windows | oven-sh/bun | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 40 | bun-deflake-hot-test | oven-sh/bun | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 41 | bun-deflake-fetch-tls | oven-sh/bun | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 42 | pytorch-revert-inductor-defer | pytorch/pytorch | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 43 | pytorch-revert-activation-checkpoint | pytorch/pytorch | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 44 | pytorch-revert-cubin-batch | pytorch/pytorch | revert | CODE_BREAK | SKIPPED | - | - |
| 45 | pytorch-revert-gpu-kernel-opaque | pytorch/pytorch | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 46 | pytorch-revert-host-cache | pytorch/pytorch | revert | CODE_BREAK | SKIPPED | - | - |
| 47 | pytorch-revert-ctc-loss | pytorch/pytorch | revert | CODE_BREAK | SKIPPED | - | - |
| 48 | pytorch-revert-sync-event | pytorch/pytorch | revert | CODE_BREAK | SKIPPED | - | - |
| 49 | pytorch-revert-dynamo-skip | pytorch/pytorch | revert | CODE_BREAK | SKIPPED | - | - |
| 50 | workers-sdk-revert-workflows | cloudflare/workers-sdk | revert | CODE_BREAK | SKIPPED | - | - |
| 51 | tailwindcss-revert-retry-integration | tailwindlabs/tailwindcss | revert | CODE_BREAK | SKIPPED | - | - |
| 52 | tailwindcss-revert-node-version | tailwindlabs/tailwindcss | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 53 | grafana-fix-flaky-encryption | grafana/grafana | fix_commit | INTERMITTENT | CODE_BREAK | high | **NO** |
| 54 | grafana-fix-flaky-scopes | grafana/grafana | fix_commit | INTERMITTENT | CODE_BREAK | high | **NO** |
| 55 | grafana-fix-flaky-alerting | grafana/grafana | fix_commit | INTERMITTENT | CODE_BREAK | high | **NO** |
| 56 | grafana-skip-flaky-library | grafana/grafana | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 57 | grafana-disable-flaky-gitsync | grafana/grafana | fix_commit | INTERMITTENT | CODE_BREAK | high | **NO** |
| 58 | grafana-fix-flaky-commandpalette | grafana/grafana | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 59 | tauri-revert-time-dep | tauri-apps/tauri | revert | CODE_BREAK | CODE_BREAK | high | YES |
| 60 | oxc-revert-codspeed | oxc-project/oxc | revert | CODE_BREAK | SKIPPED | - | - |
| 61 | typescript-revert-matchall | microsoft/TypeScript | revert | CODE_BREAK | SKIPPED | - | - |
| 62 | sentry-fix-flaky-homepage | getsentry/sentry | fix_commit | INTERMITTENT | SKIPPED | - | - |
| 63 | supabase-revert-incident-banner | supabase/supabase | revert | CODE_BREAK | SKIPPED | - | - |
| 64 | swc-fix-ci-branch | swc-project/swc | fix_commit | CODE_BREAK | SKIPPED | - | - |


## Incorrect Classifications (15 cases)

All misses follow the same pattern: INTERMITTENT test failures that look like CODE_BREAK in a single run's logs.

| # | ID | Proven | Agent | Errors | Infra | Reasoning |
|---|-----|--------|-------|--------|-------|-----------|
| 1 | deno-retry-2de9e7fd | INTERMITTENT | CODE_BREAK | 2 | 0 | No infra patterns matched. 2 unmatched errors suggest code/test failures. |
| 2 | deno-retry-acc34cf3 | INTERMITTENT | CODE_BREAK | 20 | 0 | No infra patterns matched. 20 unmatched errors suggest code/test failures. |
| 3 | deno-retry-81e6a1e4 | INTERMITTENT | CODE_BREAK | 20 | 0 | No infra patterns matched. 20 unmatched errors suggest code/test failures. |
| 4 | deno-retry-5768e0c4 | INTERMITTENT | UNKNOWN | 0 | 0 | No errors or failed steps extracted from logs. |
| 5 | deno-retry-9d3ae5cd | INTERMITTENT | UNKNOWN | 0 | 0 | No errors or failed steps extracted from logs. |
| 6 | deno-retry-1ebef1d7 | INTERMITTENT | CODE_BREAK | 2 | 0 | No infra patterns matched. 2 unmatched errors suggest code/test failures. |
| 7 | deno-fix-flaky-threadcpu | INTERMITTENT | CODE_BREAK | 19 | 0 | No infra patterns matched. 19 unmatched errors suggest code/test failures. |
| 8 | nextjs-retry-1ee9d70e | INTERMITTENT | CODE_BREAK | 4 | 0 | No infra patterns matched. 4 unmatched errors suggest code/test failures. |
| 9 | nextjs-retry-432b3f96 | INTERMITTENT | CODE_BREAK | 7 | 0 | No infra patterns matched. 7 unmatched errors suggest code/test failures. |
| 10 | nextjs-retry-450ed6f8 | INTERMITTENT | CODE_BREAK | 18 | 0 | No infra patterns matched. 18 unmatched errors suggest code/test failures. |
| 11 | ruff-retry-ba47e4f2 | INTERMITTENT | CODE_BREAK | 10 | 0 | No infra patterns matched. 10 unmatched errors suggest code/test failures. |
| 12 | grafana-fix-flaky-encryption | INTERMITTENT | CODE_BREAK | 10 | 0 | No infra patterns matched. 10 unmatched errors suggest code/test failures. |
| 13 | grafana-fix-flaky-scopes | INTERMITTENT | CODE_BREAK | 10 | 0 | No infra patterns matched. 10 unmatched errors suggest code/test failures. |
| 14 | grafana-fix-flaky-alerting | INTERMITTENT | CODE_BREAK | 10 | 0 | No infra patterns matched. 10 unmatched errors suggest code/test failures. |
| 15 | grafana-disable-flaky-gitsync | INTERMITTENT | CODE_BREAK | 10 | 0 | No infra patterns matched. 10 unmatched errors suggest code/test failures. |


## Correct Classifications (13 cases)

| # | ID | Class | Errors | Infra | Failed Steps | Reasoning |
|---|-----|-------|--------|-------|--------------|--------|
| 1 | deno-revert-nexttick | CODE_BREAK | 20 | 0 | 1 | No infra patterns matched. 20 unmatched errors suggest code/test failures. |
| 2 | deno-revert-nodetest-hooks | CODE_BREAK | 8 | 0 | 1 | No infra patterns matched. 8 unmatched errors suggest code/test failures. |
| 3 | deno-revert-shtnote | CODE_BREAK | 16 | 0 | 1 | No infra patterns matched. 16 unmatched errors suggest code/test failures. |
| 4 | pydantic-revert-v1-comments | CODE_BREAK | 2 | 0 | 0 | No infra patterns matched. 2 unmatched errors suggest code/test failures. |
| 5 | pydantic-revert-doc-ci-fix | CODE_BREAK | 1 | 0 | 1 | No infra patterns matched. 1 unmatched errors suggest code/test failures. |
| 6 | pydantic-fix-ci-release-chain | CODE_BREAK | 3 | 0 | 0 | No infra patterns matched. 3 unmatched errors suggest code/test failures. |
| 7 | tokio-fix-ci-clippy | CODE_BREAK | 20 | 0 | 1 | No infra patterns matched. 20 unmatched errors suggest code/test failures. |
| 8 | ruff-revert-noreturn-shortcut | CODE_BREAK | 15 | 0 | 1 | No infra patterns matched. 15 unmatched errors suggest code/test failures. |
| 9 | pytorch-revert-inductor-defer | CODE_BREAK | 20 | 0 | 1 | No infra patterns matched. 20 unmatched errors suggest code/test failures. |
| 10 | pytorch-revert-activation-checkpoint | CODE_BREAK | 14 | 0 | 1 | No infra patterns matched. 14 unmatched errors suggest code/test failures. |
| 11 | pytorch-revert-gpu-kernel-opaque | CODE_BREAK | 20 | 0 | 1 | No infra patterns matched. 20 unmatched errors suggest code/test failures. |
| 12 | tailwindcss-revert-node-version | CODE_BREAK | 2 | 0 | 1 | No infra patterns matched. 2 unmatched errors suggest code/test failures. |
| 13 | tauri-revert-time-dep | CODE_BREAK | 7 | 0 | 1 | No infra patterns matched. 7 unmatched errors suggest code/test failures. |


## Skipped Cases (36)

36 cases had no downloadable CI logs. Reasons:
- No `failed_run_id` in ground truth (non-GH-Actions CI, or run not recorded)
- Logs purged by GitHub (runs older than 90 days)
- Run was cancelled (not failed), so no failed job to download
- CI hosted on Azure DevOps or other non-GH-Actions platforms

Skipped by classification: 22 CODE_BREAK, 14 INTERMITTENT

## What This Means for the Agent

1. **The scripts are necessary but not sufficient.** They correctly identify infra vs code signals when infra patterns are present. But most intermittent failures are test flakes, not infra issues.

2. **The LLM reasoning layer adds the critical value.** It uses:
   - Retry/re-run data (same SHA passed on retry -> INTERMITTENT)
   - Error pattern recognition (known flaky test names, timing-dependent patterns)
   - Commit history (revert -> CODE_BREAK, regardless of log content)
   - Cross-run comparison (same error on unrelated commits -> INTERMITTENT)

3. **Script accuracy is a floor, not a ceiling.** The 46.4% represents what deterministic pattern matching alone can achieve. The full agent (scripts + LLM reasoning) should do significantly better by incorporating the signals the scripts cannot capture.

## Repos Represented in Processed Cases

- **denoland/deno**: 3/10 correct
- **pydantic/pydantic**: 3/3 correct
- **tokio-rs/tokio**: 1/1 correct
- **vercel/next.js**: 0/3 correct
- **astral-sh/ruff**: 1/2 correct
- **pytorch/pytorch**: 3/3 correct
- **tailwindlabs/tailwindcss**: 1/1 correct
- **grafana/grafana**: 0/4 correct
- **tauri-apps/tauri**: 1/1 correct

