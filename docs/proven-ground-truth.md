# Proven Ground Truth — CI Failure Benchmark

Every case below is **provably classified** from public git history — no LLM judgment required.
Evidence types: git reverts (CODE_BREAK), same-SHA retries (INTERMITTENT), fix commits (CODE_BREAK/INTERMITTENT), approval gates (ENVIRONMENT).

**107 cases** in the scored JSON corpus across **29 repos**, plus **8 additional PostHog cases** documented below (30 repos total). 89 of the 107 JSON cases have been scored against the pipeline.

## Summary

| Classification | JSON corpus (107) | + PostHog markdown (8) | Proof Method |
| --- | --- | --- | --- |
| CODE_BREAK | 48 | +2 | Reverted commits + fix commits |
| INTERMITTENT | 47 | +3 | Same-SHA retries + deflake fixes + history analysis |
| ENVIRONMENT | 11 | +3 | Approval gates + config fixes + stale branches + lint violations |
| INFRA | 1 | — | Infrastructure failures |

---

## PostHog/posthog (8 cases)

### ⚙️ posthog-claude-stale-branch

- **Classification:** `ENVIRONMENT` (stale_branch)
- **Evidence:** PR #48537 (`claude/auto-trigger-clustering-workflow`) did NOT touch `products/signals/backend/temporal/__init__.py`. The broken import (`run_signal_semantic_search_activity` from `summary`) was valid when the branch was created, but master was refactored — the function was moved to only live in `grouping`. The branch's stale `__init__.py` still imported it from both `grouping` and `summary`, crashing 59/66 Backend CI jobs at Django startup.
- **Original PR:** [pull/48537](https://github.com/PostHog/posthog/pull/48537)
- **Failed Run:** [22288503070](https://github.com/PostHog/posthog/actions/runs/22288503070)
- **Error:** `ImportError: cannot import name 'run_signal_semantic_search_activity'`
- **Notes:** Originally misclassified as CODE_BREAK. Deep investigation confirmed the PR doesn't touch the failing file — master evolved underneath the branch. Fix is `git rebase`, not a code change. Opus agent correctly identified this as ENVIRONMENT.

### 💥 posthog-claude-python-lint-errors

- **Classification:** `CODE_BREAK` (lint_violation)
- **Evidence:** Same PR #48537 also failed Python CI with 35 lint/type errors including duplicate definition of `EmitSignalWorkflow`. The `__init__.py` re-exported a symbol that conflicted.
- **Failed Run:** [22288010478](https://github.com/PostHog/posthog/actions/runs/22288010478)
- **Error:** `Found 35 errors` — duplicate definition of `EmitSignalWorkflow`, import conflicts
- **Notes:** Same Claude-authored PR as above, different CI workflow (Python CI vs Backend CI)

### ⚙️ posthog-mypy-baseline-violation-1

- **Classification:** `ENVIRONMENT` (mypy_baseline)
- **Evidence:** PR from `haacked/flag-definitions-hypercache` introduced new mypy type violations that weren't in the baseline. CI message: "Your changes introduced new violations. Mypy is your friend."
- **Failed Run:** [22288204813](https://github.com/PostHog/posthog/actions/runs/22288204813)
- **Error:** `Your changes introduced new violations` — mypy baseline drift
- **Notes:** Fix: run `pnpm run mypy-baseline-sync` to update the baseline

### ⚙️ posthog-mypy-baseline-violation-2

- **Classification:** `ENVIRONMENT` (mypy_baseline)
- **Evidence:** Same PR (`haacked/flag-definitions-hypercache`) failed again on a subsequent push with identical mypy baseline violations.
- **Failed Run:** [22288721141](https://github.com/PostHog/posthog/actions/runs/22288721141)
- **Error:** `Your changes introduced new violations` — mypy baseline drift (retry of same issue)

### ⚙️ posthog-pr-title-convention

- **Classification:** `ENVIRONMENT` (config_violation)
- **Evidence:** PR title "Fix survey stats loading order with archived response UUIDs" failed the `action-semantic-pull-request` check — missing Conventional Commits prefix (`fix:`, `feat:`, etc.). Not a code issue.
- **Failed Run:** [22288912766](https://github.com/PostHog/posthog/actions/runs/22288912766)
- **Error:** `No release type found in pull request title`
- **Notes:** Claude-authored PR. Fix is trivial: add `fix:` prefix to title

### 🎲 posthog-flaky-hogflow-output-mapping-1

- **Classification:** `INTERMITTENT` (history_analysis)
- **Evidence:** `hogFlowOutputMappingLogic` test timed out with "Timed out waiting for all listeners" → "Exceeded timeout of 5000 ms". Same test failed in 3 of 15 recent master runs (20% failure rate) across unrelated commits by different authors. Triggering commit `31acba5b` only touched `products/llm_analytics/` — completely unrelated to the `products/workflows/` test path. Passed on retry 20 minutes later.
- **Failed Run:** [23377672565](https://github.com/PostHog/posthog/actions/runs/23377672565)
- **Error:** `Timed out waiting for all listeners` in `hogFlowOutputMappingLogic.test.ts`
- **Notes:** 2,348 commits between last green and this failure. Agent correctly ignored the massive commit range because history signal (same test, 3 different SHAs) was stronger than diff signal. Kea async listener race condition.

### 🎲 posthog-flaky-hogflow-output-mapping-2

- **Classification:** `INTERMITTENT` (history_analysis)
- **Evidence:** Same `hogFlowOutputMappingLogic` test, same timeout error, different SHA (`c743f934`) by different author (nickbest-ph). Confirms the test is intermittent — not caused by any specific commit.
- **Failed Run:** [23366886569](https://github.com/PostHog/posthog/actions/runs/23366886569)
- **Error:** `Timed out waiting for all listeners` in `hogFlowOutputMappingLogic.test.ts`

### 🎲 posthog-flaky-hogflow-output-mapping-3

- **Classification:** `INTERMITTENT` (history_analysis)
- **Evidence:** Same `hogFlowOutputMappingLogic` test, same timeout error, third different SHA (`9743c83d`) by third different author (rafaeelaudibert). Three failures on three different SHAs by three different authors = definitively intermittent.
- **Failed Run:** [23365832339](https://github.com/PostHog/posthog/actions/runs/23365832339)
- **Error:** `Timed out waiting for all listeners` in `hogFlowOutputMappingLogic.test.ts`
- **Notes:** 1 test failed out of 3,580 total. Fix suggestion: increase Jest timeout or fix the unresolved promise in the `persistMappings` listener.

---

## vercel/next.js (15 cases)

### 💥 nextjs-revert-node-stream-ci

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 058d950b added a node-stream test CI workflow and was reverted the same day in afbce6a6. The CI check 'thank you, next' showed failure on the original commit. The workflow addition itself caused CI issues.
- **Original PR:** [pull/89861](https://github.com/vercel/next.js/pull/89861)
- **Original Message:** "ci: add node-stream test coverage workflow (#89861)"

### 🎲 nextjs-fix-flaky-url-hash

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 4693685b explicitly fixes tests described as 'flaky' in the commit message. Links to Datadog flakiness metrics proving the tests were intermittently failing.
- **Fix Commit:** [`4693685b`](https://github.com/vercel/next.js/commit/4693685be18ace1818d9c1ade1dae77902013a6f)
- **Notes:** Commit links to Datadog CI flakiness metrics as quantitative proof

### 🎲 nextjs-deflake-stale-time

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit a060fbf9 explicitly deflakes a test. PR body explains the test was 'flaky because browser.back() restored accordion state from BFCache, causing previously-opened LinkAccordion links to be immediately visible. This triggered uncontrolled re-prefetches.' Classic race condition flake.
- **Fix Commit:** [`a060fbf9`](https://github.com/vercel/next.js/commit/a060fbf9f7ba603bb32ab9cf9da48bfa9d3739d2)
- **Notes:** Root cause documented: BFCache state restoration causing race condition

### 🎲 nextjs-fix-flaky-app-action

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit d57459c3 increases retry timeouts for two tests explicitly described as 'flaky'. Links to Datadog flakiness metrics. Fix approach is increasing timeouts, not fixing code, proving timing-dependent intermittent failures.
- **Fix Commit:** [`d57459c3`](https://github.com/vercel/next.js/commit/d57459c31609d1897d811fd821c01b3238561da7)
- **Notes:** Timeout increase fix confirms timing-dependent flakiness

### 🎲 nextjs-unflake-use-cache

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 89c6e73c explicitly unflakes two 'use cache' tests. Links to Datadog CI flakiness metrics as quantitative proof of intermittent failures.
- **Fix Commit:** [`89c6e73c`](https://github.com/vercel/next.js/commit/89c6e73c81dc959a5a6e3d5ba74d7ced8531d9bb)

### 🎲 nextjs-retry-1ee9d70e

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23361121915 (build-and-test) failed on attempt 1, then passed on attempt 2 for the same SHA 1ee9d70e. Same code, different result = not a code break.
- **Failed Run:** [23361121915](https://github.com/vercel/next.js/actions/runs/23361121915)

### 🎲 nextjs-retry-432b3f96

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23360884572 (build-and-test) failed on attempt 1, failed on attempt 2, then passed on attempt 3 for the same SHA 432b3f96. Needed 3 attempts to pass, proving a stubborn intermittent failure.
- **Failed Run:** [23360884572](https://github.com/vercel/next.js/actions/runs/23360884572)
- **Notes:** Required 3 attempts to pass - particularly flaky

### 🎲 nextjs-retry-450ed6f8

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23360809212 (build-and-test) failed on attempt 1, then passed on attempt 2 for the same SHA 450ed6f8. Same code, different result = not a code break.
- **Failed Run:** [23360809212](https://github.com/vercel/next.js/actions/runs/23360809212)

### 💥 nextjs-revert-partial-fallback

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit e3417906 was reverted in 5ef117cd (PR #91172). Revert body says 'Reverts vercel/next.js#91163'. The original change broke deploy mode behavior.
- **Original PR:** [pull/91163](https://github.com/vercel/next.js/pull/91163)
- **Revert PR:** [pull/91172](https://github.com/vercel/next.js/pull/91172)
- **Original Message:** "Exclude partial fallback for deploy mode (#91163)"

### 💥 nextjs-revert-review-feedback

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit c83f475c was reverted in a2551c49 (PR #91159). Revert body says 'This is causing issues in unit tests so reverting to avoid regression'. Explicit reference to test failures.
- **Original PR:** [pull/90813](https://github.com/vercel/next.js/pull/90813)
- **Revert PR:** [pull/91159](https://github.com/vercel/next.js/pull/91159)
- **Original Message:** "Address review feedback: extract modules, clean up imports (#90813)"
- **Notes:** Revert body explicitly says 'causing issues in unit tests'

### 💥 nextjs-revert-ppr-removal

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Legacy PPR removal was reverted in c2bba0ea (PR #90948). Revert body says 'This caused regressions. Apparently it was not a clean removal.' Explicit reference to regressions.
- **Revert PR:** [pull/90948](https://github.com/vercel/next.js/pull/90948)
- **Notes:** Revert body explicitly says 'This caused regressions'

### 🎲 nextjs-unflake-rendering-indicator

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 9f181bd1 explicitly unflakes the rendering indicator test. Links to Datadog flakiness metrics as quantitative proof of intermittent failures.
- **Fix PR:** [pull/91650](https://github.com/vercel/next.js/pull/91650)
- **Fix Commit:** [`9f181bd1`](https://github.com/vercel/next.js/commit/9f181bd11af5f532c529a6f168fe40505f0a4d75)
- **Notes:** Links to Datadog CI flakiness metrics as proof

### 🎲 nextjs-unflake-deterministic-build

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 1e40c7c9 explicitly unflakes the deterministic build test. Links to Datadog test duration metrics showing the test was timing out intermittently.
- **Fix PR:** [pull/91646](https://github.com/vercel/next.js/pull/91646)
- **Fix Commit:** [`1e40c7c9`](https://github.com/vercel/next.js/commit/1e40c7c98727f0c5a30a73721a71b192afd6335e)
- **Notes:** Links to Datadog CI metrics as proof

### 🎲 nextjs-unflake-infinite-streaming

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 88e21cf8 explicitly unflakes the infinite streaming fetch test. Links to Datadog flakiness metrics as quantitative proof.
- **Fix PR:** [pull/91645](https://github.com/vercel/next.js/pull/91645)
- **Fix Commit:** [`88e21cf8`](https://github.com/vercel/next.js/commit/88e21cf818786d0f716011bc19e0d0a6306ba569)
- **Notes:** Links to Datadog CI flakiness metrics as proof

### 🎲 nextjs-unflake-router-events

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 649d3026 explicitly unflakes the router events deploy test. Links to Datadog flakiness metrics as quantitative proof.
- **Fix PR:** [pull/91589](https://github.com/vercel/next.js/pull/91589)
- **Fix Commit:** [`649d3026`](https://github.com/vercel/next.js/commit/649d30263535f97cc35907dc25a0d133b37d0ca7)
- **Notes:** Links to Datadog CI flakiness metrics as proof

## grafana/grafana (15 cases)

### 🎲 grafana-fix-flaky-encryption

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 08246331 explicitly fixes a test described as 'flaky' in the commit message. Proves the encryption test was intermittently failing.
- **Fix Commit:** [`08246331`](https://github.com/grafana/grafana/commit/082463316858956118652f54cd116b3dbf755f1d)

### 🎲 grafana-fix-flaky-scopes

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 88e22c79 explicitly fixes a flaky E2E test by 'waiting for viewport'. Classic timing-dependent flake where the test didn't wait for the viewport to be ready.
- **Fix Commit:** [`88e22c79`](https://github.com/grafana/grafana/commit/88e22c79e215b977e1ffbba1ad625019f054d62b)
- **Notes:** Root cause: E2E test not waiting for viewport readiness

### 🎲 grafana-fix-flaky-alerting

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 0af1aa71 explicitly fixes a flaky test. PR body explains 'A 500ms useDebounce in NotificationPoliciesFilter fires after mount with unchanged values, calling resetExpandState() and clobbering user-initiated expand/collapse state.' Proves a race condition between debounce timer and user state.
- **Fix Commit:** [`0af1aa71`](https://github.com/grafana/grafana/commit/0af1aa71e472e254d2f550f52c4a856b321079f7)
- **Notes:** Root cause documented: 500ms debounce timer race condition

### 🎲 grafana-skip-flaky-library

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit fa116a1f explicitly skips a test described as 'flaky'. The fix approach is skip (not code fix), proving the test was intermittently failing and the root cause was not worth fixing immediately.
- **Fix Commit:** [`fa116a1f`](https://github.com/grafana/grafana/commit/fa116a1fb8feaa118a86a410e4a1a633431a0b07)

### ⚙️ grafana-disable-flaky-gitsync

- **Classification:** `ENVIRONMENT` (fix_commit)
- **Evidence:** Fix commit 9693e6b2 explicitly disables a test described as 'flaky'. CI run shows failure in dashboard-search-e2e. The test was disabled rather than fixed, proving persistent intermittent failures.
- **Fix Commit:** [`9693e6b2`](https://github.com/grafana/grafana/commit/9693e6b2781cc445969be28268873adffefea6b3)
- **Failed Run:** [23363573636](https://github.com/grafana/grafana/actions/runs/23363573636)
- **Notes:** Reclassified from INTERMITTENT to ENVIRONMENT. Root cause is cache key misconfiguration in workflow YAML (references package-lock.json but repo uses yarn.lock). Not flaky — consistently broken after new deps added.

### 🎲 grafana-fix-flaky-commandpalette

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit f90f42df explicitly fixes a flaky test for the CommandPalette empty state. Proves the test was intermittently failing.
- **Fix Commit:** [`f90f42df`](https://github.com/grafana/grafana/commit/f90f42df218154de7d5b7319f05649229ff17c44)

### 💥 grafana-revert-iam-user-proxy

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit was reverted in cb1b348d1aa6. Revert PR #120411 explicitly removes the user proxy feature.

### 🎲 grafana-fix-flaky-broadcaster

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Commit message explicitly identifies a race condition in TestBroadcasterUnsubscribe and fixes it as flaky.

### 🎲 grafana-fix-flaky-notification-policies

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Commit message says 'Fix flakey test assertion' — explicitly identifying an intermittent test failure.

### 🎲 grafana-fix-flaky-profilebutton

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Commit message says 'Fix flaky ProfileButton test' — race condition with external news feed data.

### 🎲 grafana-fix-flaky-integration-test

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Commit message explicitly identifies and fixes a flaky alerting integration test.

### 🎲 grafana-skip-flaky-test-120238

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Commit message says 'Skip flaky test for now' — explicitly marking a test as intermittent.

### 🎲 grafana-disable-flaky-metadata

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit c3f55798 explicitly disables a test described as 'flaky' in the commit message. The test was disabled rather than fixed, proving persistent intermittent failures.
- **Fix PR:** [pull/120851](https://github.com/grafana/grafana/pull/120851)
- **Fix Commit:** [`c3f55798`](https://github.com/grafana/grafana/commit/c3f55798a08b69ac0623bb5e6b055a65ba8556b8)

### 🎲 grafana-remove-flaky-perf

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 6ba35cbe removes tests described as 'flaky timing-based performance tests'. Removing timing-dependent tests proves they were intermittently failing due to environment-dependent timing.
- **Fix PR:** [pull/120720](https://github.com/grafana/grafana/pull/120720)
- **Fix Commit:** [`6ba35cbe`](https://github.com/grafana/grafana/commit/6ba35cbef276ffb303cb232bbe105c2b97dfb230)
- **Notes:** Timing-based performance tests are inherently environment-dependent

### 🎲 grafana-fix-flaky-test-120711

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit f395ff97 explicitly fixes a test described as 'flaky'. CI run 23303701072 (run-dashboard-search-e2e) failed, confirming the flaky test was causing CI failures.
- **Fix PR:** [pull/120711](https://github.com/grafana/grafana/pull/120711)
- **Fix Commit:** [`f395ff97`](https://github.com/grafana/grafana/commit/f395ff97fccef7de49f874a976486361e12b3418)
- **Failed Run:** [23303701072](https://github.com/grafana/grafana/actions/runs/23303701072)

## denoland/deno (12 cases)

### 💥 deno-revert-nexttick

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 91e84aef was reverted 32 minutes later in 9f02e001. Revert message explicitly says 'This is failing on main'. CI run 22676016914 failed.
- **Original PR:** [pull/32440](https://github.com/denoland/deno/pull/32440)
- **Revert PR:** [pull/32462](https://github.com/denoland/deno/pull/32462)
- **Failed Run:** [22676016914](https://github.com/denoland/deno/actions/runs/22676016914)
- **Original Message:** "refactor(core): move nextTick/immediate queues into core, replace ops with shared buffers (#32440)"

### 💥 deno-revert-nodetest-hooks

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 9612761e was reverted in dca6b1a9. Revert message says 'The tests from this commit are flaky and failing on main'. CI run 22435698421 failed. Note: revert describes tests as 'flaky', making this a CODE_BREAK that introduced intermittent failures.
- **Original PR:** [pull/32320](https://github.com/denoland/deno/pull/32320)
- **Revert PR:** [pull/32340](https://github.com/denoland/deno/pull/32340)
- **Failed Run:** [22435698421](https://github.com/denoland/deno/actions/runs/22435698421)
- **Original Message:** "fix(ext/node): implement after, afterEach, before, and beforeEach of node:test (#32320)"
- **Notes:** The revert message mentions flakiness, but the root cause is the code change itself introducing unreliable tests

### 💥 deno-revert-shtnote

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit f08c376c was reverted 2.5 hours later in fd7ab8a4. CI run 22016607411 was cancelled (likely due to known breakage). Reverted via PR #32171.
- **Original PR:** [pull/32102](https://github.com/denoland/deno/pull/32102)
- **Revert PR:** [pull/32171](https://github.com/denoland/deno/pull/32171)
- **Failed Run:** [22016607411](https://github.com/denoland/deno/actions/runs/22016607411)
- **Original Message:** "fix(compile): use SHT_NOTE to prevent strip from removing deno compiler data (#32102)"

### 🎲 deno-retry-2de9e7fd

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23376740516 failed on attempt 1, then passed on attempt 2 for the same SHA 2de9e7fd. Same code, different result = not a code break.
- **Failed Run:** [23376740516](https://github.com/denoland/deno/actions/runs/23376740516)

### 🎲 deno-retry-acc34cf3

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23376606691 failed on attempt 1, then passed on attempt 2 for the same SHA acc34cf3. Same code, different result = not a code break.
- **Failed Run:** [23376606691](https://github.com/denoland/deno/actions/runs/23376606691)

### 🎲 deno-retry-81e6a1e4

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23376448044 failed on attempt 1, then passed on attempt 2 for the same SHA 81e6a1e4. Same code, different result = not a code break.
- **Failed Run:** [23376448044](https://github.com/denoland/deno/actions/runs/23376448044)

### 🎲 deno-retry-5768e0c4

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23356430290 failed on attempt 1, then passed on attempt 2 for the same SHA 5768e0c4. Same code, different result = not a code break.
- **Failed Run:** [23356430290](https://github.com/denoland/deno/actions/runs/23356430290)

### 🎲 deno-retry-9d3ae5cd

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23351844660 failed on attempt 1, then passed on attempt 2 for the same SHA 9d3ae5cd. Same code, different result = not a code break.
- **Failed Run:** [23351844660](https://github.com/denoland/deno/actions/runs/23351844660)

### 🎲 deno-retry-1ebef1d7

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23349299210 failed on attempt 1, then passed on attempt 2 for the same SHA 1ebef1d7. Same code, different result = not a code break.
- **Failed Run:** [23349299210](https://github.com/denoland/deno/actions/runs/23349299210)

### 🎲 deno-fix-flaky-threadcpu

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 8f17347a explicitly skips a test described as 'flaky' on Windows CI. The fix is to skip the test, not fix the underlying issue, proving the test was intermittently failing.
- **Fix Commit:** [`8f17347a`](https://github.com/denoland/deno/commit/8f17347a5d05ee27be9adef2349c56a88bd0f199)
- **Notes:** The commit message explicitly says 'flaky'. Fix approach is skip, not code fix.

### 🎲 deno-disable-flaky-wpt

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Commit message explicitly disables a flaky WPT (Web Platform Test) test.

### 🎲 deno-deflake-run-watch

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Commit message says 'deflake' — explicitly fixing an intermittent test.

## pytorch/pytorch (12 cases)

### 💥 pytorch-revert-inductor-defer

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit f0c3582e was auto-reverted by pytorch's autorevert bot in 666b2a03. Revert message says 'Reverted automatically by pytorch's autorevert'. The trunk CI run failed. PyTorch auto-revert is triggered by CI failure detection.
- **Original PR:** [pull/177783](https://github.com/pytorch/pytorch/pull/177783)
- **Failed Run:** [23374780519](https://github.com/pytorch/pytorch/actions/runs/23374780519)
- **Original Message:** "[inductor] Defer input size/stride assertions to first use (#177783)"
- **Notes:** PyTorch's autorevert bot provides definitive proof - it only reverts when CI fails

### 💥 pytorch-revert-activation-checkpoint

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit eada6ed0 was auto-reverted by pytorch's autorevert bot in b5069332. Multiple CI workflows (inductor, vllm-test, pull) failed on the original commit.
- **Original PR:** [pull/177396](https://github.com/pytorch/pytorch/pull/177396)
- **Failed Run:** [23358608334](https://github.com/pytorch/pytorch/actions/runs/23358608334)
- **Original Message:** "Fix activation checkpoint metadata loss through custom autograd.Function (#177396)"
- **Notes:** Auto-reverted by pytorch-auto-revert bot

### 💥 pytorch-revert-cubin-batch

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 64d0e4bf was auto-reverted by pytorch's autorevert bot in b82dc697. Revert message explicitly says 'Reverted automatically by pytorch's autorevert'.
- **Original PR:** [pull/177864](https://github.com/pytorch/pytorch/pull/177864)
- **Original Message:** "[inductor] Batch cubin-to-obj conversion using .incbin assembly (#177864)"
- **Notes:** Auto-reverted by pytorch-auto-revert bot

### 💥 pytorch-revert-gpu-kernel-opaque

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 25908a74 was reverted in 0feb9040. Revert message says 'Breaks build' with a link to the PR comment confirming the build breakage.
- **Original PR:** [pull/177796](https://github.com/pytorch/pytorch/pull/177796)
- **Original Message:** "Fix gpu_kernel_opaque for large tensors (#177796)"
- **Notes:** Revert message explicitly says 'Breaks build'

### 💥 pytorch-revert-host-cache

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 44326ea0 was reverted in 3b54014d. Revert message says 'sorry this breaks internal test due to error: undefined symbol: at::getHostAllocator(c10::DeviceType)'. Clear linker error proving CODE_BREAK.
- **Original PR:** [pull/171270](https://github.com/pytorch/pytorch/pull/171270)
- **Original Message:** "Introduce a unified API to empty the host cache memory (#171270)"
- **Notes:** Revert message contains the exact error: undefined symbol. Linker error.

### 💥 pytorch-revert-ctc-loss

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 0f1438d5 was reverted in 5ff556e0. Revert message says 'reverted internally... due to cause an internal sev'. The code change caused a severity incident.
- **Original PR:** [pull/176911](https://github.com/pytorch/pytorch/pull/176911)
- **Original Message:** "Fix behavor of CTC loss cuDNN backend when `zero_infinity=True` (#176911)"
- **Notes:** Caused an internal severity incident, proving the code change broke functionality

### 💥 pytorch-revert-sync-event

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 1f2704a7 was auto-reverted by pytorch's autorevert bot in 7290208b. Revert message explicitly says 'Reverted automatically by pytorch's autorevert'.
- **Original PR:** [pull/177613](https://github.com/pytorch/pytorch/pull/177613)
- **Original Message:** "[dynamo] Add synchronize_event custom op for Event.synchronize() (#177613)"
- **Notes:** Auto-reverted by pytorch-auto-revert bot. Part of a triple revert (3 related PRs reverted together).

### 💥 pytorch-revert-dynamo-skip

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 229ace0c was reverted in a1f66ece (PR #178015). The commit detecting Dynamo test skips caused issues requiring revert.
- **Original PR:** [pull/176795](https://github.com/pytorch/pytorch/pull/176795)
- **Revert PR:** [pull/178015](https://github.com/pytorch/pytorch/pull/178015)
- **Original Message:** "Detect when Dynamo skips a CPython test case. (#176795)"

### 💥 pytorch-revert-diagonal-lowering

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit a151f8e8 was auto-reverted by pytorch's autorevert bot in 06858a1f. PyTorch auto-revert is triggered by CI failure detection.
- **Original PR:** [pull/176930](https://github.com/pytorch/pytorch/pull/176930)
- **Original Message:** "Replace deprecated check in inductor diagonal lowering (#176930)"
- **Notes:** Auto-reverted by pytorch-auto-revert bot

### 💥 pytorch-revert-leaf-function

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 2a665abf was auto-reverted by pytorch's autorevert bot in 47c6d33b. PyTorch auto-revert is triggered by CI failure detection.
- **Original PR:** [pull/176641](https://github.com/pytorch/pytorch/pull/176641)
- **Original Message:** "[leaf_function] change requires_grad_indices to be a string (#176641)"
- **Notes:** Auto-reverted by pytorch-auto-revert bot

### 💥 pytorch-revert-decomp-fn

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 10462d07 was auto-reverted by pytorch's autorevert bot in 547d34cc. PyTorch auto-revert is triggered by CI failure detection.
- **Original PR:** [pull/176811](https://github.com/pytorch/pytorch/pull/176811)
- **Original Message:** "Pass get_decomp_fn Parameter through inductor (#176811)"
- **Notes:** Auto-reverted by pytorch-auto-revert bot

### 💥 pytorch-revert-fsdp2

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit ea18bd3e was auto-reverted by pytorch's autorevert bot in c28212c1. PyTorch auto-revert is triggered by CI failure detection.
- **Original PR:** [pull/177948](https://github.com/pytorch/pytorch/pull/177948)
- **Original Message:** "[FSDP2] support non-float parameters (#177948)"
- **Notes:** Auto-reverted by pytorch-auto-revert bot

## oven-sh/bun (10 cases)

### 💥 bun-revert-terminate-process

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit b2e657ec replaced ExitProcess() with TerminateProcess() to prevent NAPI segfaults, but was reverted in f1a040d3. The fix itself caused other issues requiring revert.
- **Original PR:** [pull/27829](https://github.com/oven-sh/bun/pull/27829)
- **Original Message:** "fix(windows): use TerminateProcess to prevent NAPI module segfault on exit (#27829)"

### 💥 bun-revert-bytecode-import

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 87deb0e9 fixed the CJS lowering pass for --bytecode but was reverted in 226d26f1. The fix for the bytecode bundler issue itself introduced regressions.
- **Original PR:** [pull/27175](https://github.com/oven-sh/bun/pull/27175)
- **Original Message:** "fix(bundler): default import from 'bun' with --bytecode no longer undefined (#27175)"

### 💥 bun-revert-readable-cancel

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 32230cc0 changed ReadableStream cancel behavior on normal completion but was reverted in 4de50d25. The behavior change caused regressions.
- **Original PR:** [pull/27214](https://github.com/oven-sh/bun/pull/27214)
- **Original Message:** "fix: don't call direct ReadableStream cancel on normal completion (#27214)"

### 💥 bun-revert-esm-registry

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 21c3439b changed ESM registry cleanup on require() failures but was reverted in b509acb5. The cleanup logic caused other issues.
- **Original PR:** [pull/27288](https://github.com/oven-sh/bun/pull/27288)
- **Original Message:** "fix: clean up ESM registry when require() of ESM module fails (#27288)"

### 🎲 bun-deflake-serve-body-leak

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 9e93bfa1 explicitly deflakes the serve-body-leak test. PR body explains the test sends 140k requests with 512KB payloads and under ASAN causes timeouts and crashes due to 2-3x memory overhead. Classic environment-dependent intermittent.
- **Fix Commit:** [`9e93bfa1`](https://github.com/oven-sh/bun/commit/9e93bfa1b69a2f9b8c05acb15e02c5506dd4cbc8)
- **Notes:** Test passes under normal builds but fails under ASAN due to memory overhead. Later reverted (2ac158c8) because the skip approach was wrong, but the underlying flakiness is proven.

### 🎲 bun-deflake-css-test

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 89c9124f explicitly deflakes css.test.ts. PR body explains 'The css.test.ts test was flaking on Windows because the Node.js client subprocess would sometimes exit before the HMR socket connection message was printed.' Classic race condition flake.
- **Fix Commit:** [`89c9124f`](https://github.com/oven-sh/bun/commit/89c9124fa36c3e6f9726d94ea0e5e68854238310)
- **Notes:** Root cause documented: Node.js subprocess race condition on Windows

### 🎲 bun-deflake-compile-windows

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 256bba7b explicitly deflakes a test. PR body explains 'The test was running 5 sequential bun build --compile invocations in a single test case. On slow Windows CI machines under load, this easily exceeds the 90s timeout.' CI-environment-dependent timeout flake.
- **Fix Commit:** [`256bba7b`](https://github.com/oven-sh/bun/commit/256bba7b0cc7ac17faf3708eecddfac68985fef8)
- **Notes:** Root cause: sequential operations exceeding timeout on slow CI machines

### 🎲 bun-deflake-hot-test

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit a04817ce explicitly deflakes hot.test.ts. PR body explains the sourcemap tests had a 'continue outer' pattern that jumped back when duplicate/stale errors were encountered, causing flaky behavior.
- **Fix Commit:** [`a04817ce`](https://github.com/oven-sh/bun/commit/a04817ce2b7f1a1e8b7cbf8af8f2c027ab072f1d)
- **Notes:** Root cause: error handling loop pattern causing stale error processing

### 🎲 bun-deflake-fetch-tls

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 57a36224 explicitly deflakes the TLS fetch test. The commit message directly states 'Deflake', proving the test was intermittently failing.
- **Fix Commit:** [`57a36224`](https://github.com/oven-sh/bun/commit/57a36224f3c7b232dcb21eb30c28b9097f9d20fc)

### 🎲 bun-deflake-stdio

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 11bc2d98 explicitly deflakes the stdio passthrough test. The commit message says the test was timing out on slow CI machines, a classic environment-dependent intermittent failure.
- **Fix PR:** [pull/27868](https://github.com/oven-sh/bun/pull/27868)
- **Fix Commit:** [`11bc2d98`](https://github.com/oven-sh/bun/commit/11bc2d986c3ebc93ce8d66f14c4e4e9c0f122a73)
- **Notes:** Root cause: test timeout on slow CI machines

## sveltejs/svelte (5 cases)

### 💥 svelte-revert-derived-eval

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit e3f06f9f was reverted in 7dc864d9 (PR #17869). Revert message says 'Reverts sveltejs/svelte#17852, because it isn't a real fix'. The original approach was wrong and caused issues, confirmed by linking to PR #17868.
- **Original PR:** [pull/17852](https://github.com/sveltejs/svelte/pull/17852)
- **Revert PR:** [pull/17869](https://github.com/sveltejs/svelte/pull/17869)
- **Original Message:** "fix: skip derived re-evaluation inside inert effect blocks (#17852)"

### 💥 svelte-fix-ci-prettier

- **Classification:** `CODE_BREAK` (fix_commit)
- **Evidence:** Fix commit fa4f1c45 message is 'Just fixing CI' with an eye-roll emoji, indicating CI was broken by formatting issues. A formatting-only commit that fixes CI proves a previous commit broke the CI formatting check.
- **Fix Commit:** [`fa4f1c45`](https://github.com/sveltejs/svelte/commit/fa4f1c45f435193c00380bd836aa068eafa203b8)
- **Notes:** CI was broken by formatting issues from a previous commit

### ⚙️ svelte-retry-ci-1

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23364314629 (CI) had action_required on attempt 1, then passed on attempt 2 for the same SHA a2a53230. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23364314629](https://github.com/sveltejs/svelte/actions/runs/23364314629)

### ⚙️ svelte-retry-ci-2

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23306469813 (CI) had action_required on attempt 1, then passed on attempt 2 for the same SHA 7adfcac8. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23306469813](https://github.com/sveltejs/svelte/actions/runs/23306469813)

### ⚙️ svelte-retry-ci-3

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23303294501 (CI) had action_required on attempt 1, then passed on attempt 2 for the same SHA 4676f13a. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23303294501](https://github.com/sveltejs/svelte/actions/runs/23303294501)

## pydantic/pydantic (4 cases)

### 🧱 pydantic-revert-v1-comments

- **Classification:** `INFRA` (revert)
- **Evidence:** Commit 4f0ce4c7 was reverted in 4b92ae33 (PR #12889). Revert body says 'It modifies V1 code, which shouldn't be modified.' CI run 22435811777 failed. [CORRECTED 2026-03-22: The commit only changed 2 comment typos (zero functional code). All CI failures were network errors (curl:52 empty reply, http2 stream refused). Adjacent commits at the same time had identical failures. The PR branch run 47min earlier passed. Revert was for policy (don't modify V1), not CI failures.]
- **Revert PR:** [pull/12889](https://github.com/pydantic/pydantic/pull/12889)
- **Failed Run:** [22435811777](https://github.com/pydantic/pydantic/actions/runs/22435811777)
- **Original Message:** "Fix duplicated words in v1 comments (#12865)"

### 💥 pydantic-revert-doc-ci-fix

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 2c0dcfc4 applied a temporary CI fix that was then reverted in 414b7410 (PR #12702). The original commit's Third party tests run (20955972114) failed. The revert happened the same day, indicating the fix either didn't work or caused other issues.
- **Failed Run:** [20955972114](https://github.com/pydantic/pydantic/actions/runs/20955972114)
- **Original Message:** "Apply temporary fix for documentation CI (#12699)"

### 🎲 pydantic-fix-flaky-date

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 3e301604 explicitly fixes a test described as 'flaky' in the commit message. This proves the test was intermittently failing.
- **Fix Commit:** [`3e301604`](https://github.com/pydantic/pydantic/commit/3e3016046cec17e1be740f7c88d7e1fca86e6d5c)
- **Notes:** Commit message explicitly says 'flaky'

### 💥 pydantic-fix-ci-release-chain

- **Classification:** `CODE_BREAK` (fix_commit)
- **Evidence:** The 'Prepare release 2.13.0b1' commit (9bd9d488) broke the CI release pipeline. It took 4 successive 'Fix CI release job' commits over 2 days to fix it, proving the original commit broke CI.
- **Failed Run:** [22254487440](https://github.com/pydantic/pydantic/actions/runs/22254487440)

## astral-sh/ruff (4 cases)

### 💥 ruff-revert-noreturn-shortcut

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 85a8516e was reverted in 3bfdb120 (PR #23955). The original CI run showed a failure on the CI workflow. Removing the NoReturn optimization caused issues that required reverting.
- **Original PR:** [pull/23378](https://github.com/astral-sh/ruff/pull/23378)
- **Revert PR:** [pull/23955](https://github.com/astral-sh/ruff/pull/23955)
- **Failed Run:** [23082931756](https://github.com/astral-sh/ruff/actions/runs/23082931756)
- **Original Message:** "[ty] Completely remove the `NoReturn` shortcut optimization (#23378)"

### 💥 ruff-revert-bitcode

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 90f8843e was reverted in 04d8a669 (PR #23935). Revert body says 'bitcode depends on unsound code' linking to github.com/SoftbearStudios/bitcode/issues/50. The dependency had a soundness issue that made it unsuitable.
- **Original PR:** [pull/23544](https://github.com/astral-sh/ruff/pull/23544)
- **Revert PR:** [pull/23935](https://github.com/astral-sh/ruff/pull/23935)
- **Original Message:** "[`ruff`] use `bitcode` instead of `bincode` (#23544)"
- **Notes:** Reverted due to upstream dependency having unsound code, not CI failure per se, but the code change introduced a problematic dependency

### 🎲 ruff-retry-ba47e4f2

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23177429510 (CI workflow) showed 'action_required' on attempt 1, then passed on attempt 2 for the same SHA ba47e4f2. Same code, different result = not a code break.
- **Failed Run:** [23177429510](https://github.com/astral-sh/ruff/actions/runs/23177429510)
- **Notes:** Mislabeled — attempt 1 was action_required (fork PR approval hold), not a CI failure. Removed from benchmark.

### 💥 ruff-revert-noreturn-ty

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit was reverted in 3bfdb1208392. CI run 23082931756 failed on the parent commit.

## microsoft/TypeScript (4 cases)

### 💥 typescript-revert-matchall

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** The original PR (#62873) attempted to fix String.prototype.matchAll type, but was reverted in PR #62885. Revert body says 'It did not fix the linked issue, but instead actually fixed #47310, which is marked as working-as-intended for the same reason as why we ban other params for strictness' sake.' The type fix was wrong.
- **Revert PR:** [pull/62885](https://github.com/microsoft/TypeScript/pull/62885)
- **Original Message:** "Revert "ES2020: fix String.prototype.matchAll type and description" (#62885)"
- **Notes:** Revert body provides clear reasoning: the fix changed intentional behavior

### 💥 typescript-revert-jsx-scanning

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 02672d28 was reverted in 5f183ad7 (PR #62423). Revert body says 'I'm not sure if it's worth the crashing it seems to be causing downstream' and links to typescript-eslint and eslint-stylistic issues. The change caused crashes in downstream tooling.
- **Original PR:** [pull/61928](https://github.com/microsoft/TypeScript/pull/61928)
- **Revert PR:** [pull/62423](https://github.com/microsoft/TypeScript/pull/62423)
- **Original Message:** "Use jsx language variant for jsx file scanning in getChildren (#61928)"
- **Notes:** Caused downstream crashes in typescript-eslint and eslint-stylistic

### ⚙️ typescript-retry-code-scanning-1

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23339535772 (Code Scanning - Action) had action_required on attempt 1, then passed on attempt 2 for the same SHA f33a70b6. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23339535772](https://github.com/microsoft/TypeScript/actions/runs/23339535772)

### ⚙️ typescript-retry-code-scanning-2

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23034597781 (Code Scanning - Action) had action_required on attempt 1, then passed on attempt 2 for the same SHA cbe4e604. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23034597781](https://github.com/microsoft/TypeScript/actions/runs/23034597781)

## prisma/prisma (3 cases)

### 🎲 prisma-remove-flaky-benchmarks

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Commit message says 'remove flaky benchmarks' — removing unreliable benchmark tests.

### ⚙️ prisma-retry-ci-1

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23195954271 (CI) had action_required on attempt 1, then passed on attempt 2 for the same SHA fd024297. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23195954271](https://github.com/prisma/prisma/actions/runs/23195954271)

### ⚙️ prisma-retry-ci-2

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23147325108 (CI) had action_required on attempt 1, then passed on attempt 2 for the same SHA 943144c8. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23147325108](https://github.com/prisma/prisma/actions/runs/23147325108)

## tailwindlabs/tailwindcss (2 cases)

### 💥 tailwindcss-revert-retry-integration

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit ffcb96a5 added 3x retry for flaky integration tests. Original message says 'This is not ideal, but it prevents some manual work when CI is a bit too flaky'. Reverted same day in 4b507b0a along with other CI workarounds, suggesting a batch CI fix approach was tried and abandoned.
- **Original Message:** "retry integration tests 3 times before actually failing"
- **Notes:** Part of a batch of 5 CI-related commits all reverted on the same day. The original commit acknowledged CI was 'flaky' but the workaround approach was wrong.

### 💥 tailwindcss-revert-node-version

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 1f9ac73d changed the Node version for release workflows because '@inquirer/core relies on a modern Node version'. Reverted same day in 4719dd98, suggesting the Node version change broke the release workflow.
- **Original Message:** "run release workflows against newer Node version"
- **Notes:** Part of a batch of CI-related commits all reverted on the same day

## spring-projects/spring-boot (2 cases)

### 💥 spring-boot-revert-kotlin-upgrade

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 85c8432b was reverted in 23e671f1. Revert message explicitly says 'The upgrade breaks various tests in spring-boot-gradle-plugin that use the Kotlin DSL.' Clear test breakage from a dependency upgrade.
- **Original Message:** "Upgrade to Kotlin 2.3.20"
- **Notes:** Revert message contains exact description of what broke: Kotlin DSL tests in gradle plugin

### 💥 spring-boot-revert-es-client

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 5d54a0a1 upgraded Elasticsearch Client and was reverted in 040e19ee. Dependency upgrade caused issues requiring revert. See gh-49603.
- **Original Message:** "Upgrade to Elasticsearch Client 9.3.2"

## docker/compose (2 cases)

### 🎲 docker-compose-retry-ci-1

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 22681887275 (ci) failed on attempt 1, then passed on attempt 2 for the same SHA eb012efd. Same code, different result = not a code break.
- **Failed Run:** [22681887275](https://github.com/docker/compose/actions/runs/22681887275)

### 🎲 docker-compose-retry-ci-2

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23344527954 (ci) had action_required on attempt 1, then passed on attempt 2 for the same SHA d10613fc. Same code, different result = not a code break.
- **Failed Run:** [23344527954](https://github.com/docker/compose/actions/runs/23344527954)

## microsoft/vscode (2 cases)

### ⚙️ vscode-retry-code-oss-1

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23390349600 (Code OSS) had action_required on attempt 1, then passed on attempt 2 for the same SHA 9b462d88. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23390349600](https://github.com/microsoft/vscode/actions/runs/23390349600)

### 🎲 vscode-retry-code-oss-2

- **Classification:** `INTERMITTENT` (same_sha_retry)
- **Evidence:** CI run 23386792023 (Code OSS) failed on attempt 1, then passed on attempt 2 for the same SHA ceccafe0. Same code, different result = not a code break.
- **Failed Run:** [23386792023](https://github.com/microsoft/vscode/actions/runs/23386792023)

## rails/rails (1 cases)

### 💥 rails-revert-minitest-bisect

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit f3ee60b4 was reverted in d8ec84a2 (PR #56883). Revert body says 'minitest 6.0.2 supports -bisect option without this workaround needed', confirming the original approach was problematic. No direct CI run found for original merge commit (Rails uses bot-triggered runs).
- **Original PR:** [pull/56647](https://github.com/rails/rails/pull/56647)
- **Revert PR:** [pull/56883](https://github.com/rails/rails/pull/56883)
- **Original Message:** "Load minitest server plugin to run minitest with --bisect option (#56647)"
- **Notes:** Rails CI runs are triggered differently from standard GH Actions, so direct run ID not available

## ansible/ansible (1 cases)

### 💥 ansible-revert-sensitive-info

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 19e9f3da was reverted 2 days later in fd76cc28 (PR #84959). Ansible CI check-run 'CI' shows failure. CI is hosted on Azure DevOps, not GitHub Actions.
- **Original PR:** [pull/84699](https://github.com/ansible/ansible/pull/84699)
- **Revert PR:** [pull/84959](https://github.com/ansible/ansible/pull/84959)
- **Failed Run:** [null](https://dev.azure.com/ansible/fc938e26-c865-4d62-b731-a77bbe8bf5c4/_build/results?buildId=142342)
- **Original Message:** "basic: remember the user sensitive information to use later (#84699)"
- **Notes:** Ansible uses Azure DevOps for CI, not GitHub Actions. Check-run shows failure.

## starship/starship (1 cases)

### 💥 starship-revert-meta-variables

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 286b0f2b was reverted in 5736b481 (PR #7103). PR body says 'The #6338 PR some fallout, so I would suggest reverting'. Original CI passed (runs 17695001289 succeeded), but revert was done due to runtime/behavioral issues ('fallout').
- **Original PR:** [pull/6338](https://github.com/starship/starship/pull/6338)
- **Revert PR:** [pull/7103](https://github.com/starship/starship/pull/7103)
- **Original Message:** "fix: consider text-only meta variables in conditionals set if non-empty (#6338)"
- **Notes:** CI passed for the original commit, but the code change caused behavioral issues caught after merge. This is a CODE_BREAK that wasn't caught by CI at merge time.

## django/django (1 cases)

### 🎲 django-fix-yearend-boundary

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Two commits fixing the same year-end boundary condition test failure. The tests only fail around year boundaries (timing-dependent), making this a classic intermittent/environment-dependent failure. Follow-up fix needed because the first fix was insufficient.
- **Fix Commit:** [`37284896`](https://github.com/django/django/commit/37284896f08e120505c8c01918b9d6bba03c2204)
- **Notes:** Year-end boundary conditions are a textbook intermittent: tests pass most of the year, fail around Dec 31/Jan 1

## tokio-rs/tokio (1 cases)

### 💥 tokio-fix-ci-clippy

- **Classification:** `CODE_BREAK` (fix_commit)
- **Evidence:** Fix commit e35fd6d6 explicitly fixes the CI clippy step. The PR body mentions 'When updating the tokio version, the clippy step does not...' suggesting a version bump broke CI configuration. The parent commit (03fe44c1) passed CI, so this was a CI config issue triggered by version changes.
- **Fix PR:** [pull/7935](https://github.com/tokio-rs/tokio/pull/7935)
- **Fix Commit:** [`e35fd6d6`](https://github.com/tokio-rs/tokio/commit/e35fd6d6b7d9a8ba37ee621835ef91372c2565cb)
- **Notes:** CI configuration issue in the clippy step, not an infra/intermittent failure

## cloudflare/workers-sdk (1 cases)

### 💥 workers-sdk-revert-workflows

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 8d4ef788 was reverted in 22b51cd1 (PR #12872). Revert body says 'We are now seeing constant CI errors in the Tests (Windows) CI job' and links to a failing CI run. The revert was done to restore CI stability.
- **Original PR:** [pull/12814](https://github.com/cloudflare/workers-sdk/pull/12814)
- **Revert PR:** [pull/12872](https://github.com/cloudflare/workers-sdk/pull/12872)
- **Failed Run:** [null](https://github.com/cloudflare/workers-sdk/actions/runs/23015495128)
- **Original Message:** "[Workflows] Implement Workflows instance methods (#12814)"
- **Notes:** Revert body explicitly references 'constant CI errors' and links to failing run

## tauri-apps/tauri (1 cases)

### 💥 tauri-revert-time-dep

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 86c8c870 updated the `time` crate as a security fix via Renovate bot but was reverted in 2d0b80eb. Dependency update broke something, requiring revert.
- **Original Message:** "chore(deps): update rust crate time to v0.3.47 [security] (#14902)"
- **Notes:** Automated dependency update that caused issues. CI on the original passed, suggesting runtime or compatibility issues.

## oxc-project/oxc (1 cases)

### 💥 oxc-revert-codspeed

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 09a11acd removed the cargo-codspeed binary install step, but this was reverted in b74bcb5b. Removing the install step broke the CI benchmarking pipeline. Original CI passed (CodSpeed Analysis succeeded), but the change caused issues in subsequent runs.
- **Original Message:** "chore(ci): no need to install cargo-codspeed as binary (#20324)"
- **Notes:** CI configuration change that broke benchmarking pipeline

## getsentry/sentry (1 cases)

### 🎲 sentry-fix-flaky-homepage

- **Classification:** `INTERMITTENT` (fix_commit)
- **Evidence:** Fix commit 825b6730 explicitly fixes a flaky test assertion for homepage_query bucket counts. Proves the test was intermittently failing due to non-deterministic bucket counts.
- **Fix Commit:** [`825b6730`](https://github.com/getsentry/sentry/commit/825b67307c5afbfc5a9a2e8bfb0c5628728ae021)

## supabase/supabase (1 cases)

### 💥 supabase-revert-incident-banner

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit d47fd243 disabled the incident-banner query but was reverted in 05339049 (PR #43933). The fix for the incident banner caused issues requiring revert.
- **Original PR:** [pull/43783](https://github.com/supabase/supabase/pull/43783)
- **Revert PR:** [pull/43933](https://github.com/supabase/supabase/pull/43933)
- **Original Message:** "fix: Disable`/incident-banner` query (#43783)"

## swc-project/swc (1 cases)

### 💥 swc-fix-ci-branch

- **Classification:** `CODE_BREAK` (fix_commit)
- **Evidence:** Fix commit 4eab592b is explicitly titled 'fix CI for branch'. PR body says 'This PR starts with an empty commit to trigger CI, then follows up with CI fixes as needed.' Proves CI was broken and required dedicated fix commits.
- **Fix Commit:** [`4eab592b`](https://github.com/swc-project/swc/commit/4eab592b56525906a6b4cc626a80ee5b4e3735b6)
- **Notes:** CI was broken enough to require a dedicated PR with an empty commit to trigger CI + follow-up fixes

## flutter/flutter (1 cases)

### 💥 flutter-revert-linux-reuse-sibling

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit 183653 was reverted in 685f469903a9 (PR #183871). Linux sibling reuse feature broke CI.

## facebook/react (1 cases)

### 💥 react-revert-vardecl-location

- **Classification:** `CODE_BREAK` (revert)
- **Evidence:** Commit d3eb5662 was reverted in 80cb7a99. Revert PR body is simply 'This broke main.' CI run 20145098898 '(Compiler) TypeScript' failed on the original commit.
- **Original PR:** [pull/35129](https://github.com/facebook/react/pull/35129)
- **Revert PR:** [pull/35346](https://github.com/facebook/react/pull/35346)
- **Failed Run:** [20145098898](https://github.com/facebook/react/actions/runs/20145098898)
- **Original Message:** "[compiler] Fix VariableDeclarator source location (#35129)"

## biomejs/biome (1 cases)

### ⚙️ biome-retry-pr-check

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23388114355 (Pull request) had action_required on attempt 1, then passed on attempt 2 for the same SHA 0bcd5fee. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23388114355](https://github.com/biomejs/biome/actions/runs/23388114355)

## nodejs/node (1 cases)

### ⚙️ nodejs-retry-ci

- **Classification:** `ENVIRONMENT` (approval_gate)
- **Evidence:** CI run 23386864739 (First commit message adheres to guidelines) had action_required on attempt 1, then passed on attempt 2 for the same SHA 8fd82f2c. Same code, different result = not a code break. [CORRECTED 2026-03-22: Attempt 1 had action_required with 0 jobs — this was a GitHub approval gate for fork/external PRs, not an intermittent test failure.]
- **Failed Run:** [23386864739](https://github.com/nodejs/node/actions/runs/23386864739)
