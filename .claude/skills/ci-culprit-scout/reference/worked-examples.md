# Worked Examples

9 detailed worked examples covering all 4 classification types plus ambiguous and multi-suspect cases. Read this file when you need to calibrate your reasoning on a tricky case.

### Example 1: Dependency Platform Mismatch → ENVIRONMENT (High)
**Error:** `markupsafe==3.0.3 can't be installed — no wheel for current platform. Using CPython 3.12 but only cp314 wheels available`
**Failed step:** `uv sync --all-extras` exit code 2
**Reasoning:** Wheel availability for a specific Python version. The package index is serving wheels built for a newer Python. NOT infra (registry works fine), NOT code break (no application code involved). Environment/config issue — needs a version pin or platform constraint.
**Classification:** ENVIRONMENT, High confidence
**Fix:** Pin markupsafe to a version with cp312 wheels, or add a platform constraint

### Example 2: Code Formatter Violation → ENVIRONMENT (High)
**Error:** `Would reformat: app/api/auth.py` + `2 files would be reformatted` + exit code 1
**Failed step:** `ruff format --check .`
**Reasoning:** ruff check passed but format check failed. Someone pushed without running the formatter. Not a code BUG — the code works — it's a style violation.
**Classification:** ENVIRONMENT, High confidence
**Fix:** Run `ruff format app/api/auth.py tests/core/test_posthog.py`

### Example 3: Missing Test Dependency → ENVIRONMENT (High)
**Error:** `ModuleNotFoundError: No module named 'hypothesis'` during test collection
**Failed step:** `make test` exit code 2
**Reasoning:** Test suite can't even collect because a dependency is missing. CI didn't install test dependencies properly. No commits changed test code or dependencies.
**Classification:** ENVIRONMENT, High confidence
**Fix:** Add `hypothesis` to test dependencies or fix the install step

### Example 4: Missing PR Label → ENVIRONMENT (High)
**Error:** `Label check failed: required 1 of 'breaking', 'feature', 'bug', 'refactor', 'docs'... but found 0`
**Failed step:** None detected (GitHub Action check)
**Reasoning:** PR process check, not a build or test failure. No code investigation needed.
**Classification:** ENVIRONMENT, High confidence
**Fix:** Add one of the required labels to the PR

### Example 5: Docker Rate Limit → INFRA (High)
**Error:** `toomanyrequests: You have reached your pull rate limit` during `docker pull node:20`
**Failed step:** `Build Docker image` exit code 1
**Reasoning:** Docker Hub is rate-limiting the CI runner. The Dockerfile hasn't changed. Same image pulled successfully yesterday. This is a transient infrastructure issue.
**Classification:** INFRA, High confidence
**Fix:** Retry the job, or configure a registry mirror / authenticated pull

### Example 6: Test Failure From Code Change → CODE BREAK (High)
**Repo:** Python backend with pytest
**Error:** `TypeError: 'NoneType' object is not callable` in `tests/core/test_pipeline.py::test_ingest`
**Failed step:** "Run pytest tests/ -v" with exit code 1
**Stack trace points to:** `backend/core/pipeline.py:87` calling `self.chunker.split(text)`
**Commit signals:** Commit `abc1234` by alice ("refactor pipeline chunking logic") changed `backend/core/pipeline.py` (+45/-12) and `backend/core/chunker.py` (+20/-5). File path `backend/core/pipeline.py` overlaps with error trace.
**Reasoning:** The stack trace points directly at `pipeline.py:87` — the exact file alice's commit modified. The refactor changed the chunking logic, and the error says `chunker.split` is None — likely the refactor broke the initialization or import of the chunker. This is a clear code break.
**Classification:** CODE BREAK, High confidence
**Culprit:** `abc1234` by alice — "refactor pipeline chunking logic"
**Fix:** Check that `self.chunker` is properly initialized in the pipeline constructor after the refactor

### Example 7: Flaky Test → INTERMITTENT (Medium)
**Repo:** Any project with async tests
**Error:** `AssertionError: expected response within 5s` in `test_websocket_reconnect`
**PostHog data:** This job has a 35% failure rate over the last 7 days, with passes interspersed
**Reasoning:** The test is timing-dependent (5s timeout) and the failure rate is in the intermittent zone (15-60%). Different runs on the same SHA sometimes pass and sometimes fail. This isn't infrastructure and it isn't a new code break — it's a flaky test.
**Classification:** INTERMITTENT, Medium confidence
**Fix:** Increase the timeout or add retry logic to the test. Flag for the team to investigate the underlying race condition.

### Example 8: Ambiguous DLL Load → ENVIRONMENT (Low)
**Error:** `OSError: module could not be found` on Windows ARM64
**Failed step:** `Run pytest tests/` exit code 1
**Reasoning:** No clear infra pattern. Could be environment (missing runtime) or code-break (wrong build config). The error is about a native module not loading, but there's no commit that changed build configuration recently. The CI runner is Windows ARM64 which may not have the required Visual C++ redistributable. However, a recent commit did add a new native dependency. Can't determine root cause without more investigation.
**Classification:** ENVIRONMENT, Low confidence — needs investigation
**Fix:** Check if the Windows ARM64 runner has the required native runtimes installed. If the new dependency requires a specific redistributable, add it to the CI setup step.

### Example 9: Multi-Suspect Code Break → CODE BREAK (Medium)
**Repo:** Python backend with 3 commits between green and red
**Error:** `AttributeError: 'UserModel' object has no attribute 'validate_email'` in `tests/test_user_api.py::test_create_user`
**Commit signals:** 3 commits touched related files. Commit A changed the model (`models/user.py` +30/-15), commit B changed the API handler (`api/users.py` +20/-8), commit C changed the test (`tests/test_user_api.py` +10/-5).
**Reasoning:** File overlap is strongest with commit A — it modified `models/user.py` where `validate_email` should live. But commit B changed error handling in the API layer that could mask the issue. Commit C only updated test expectations. Reading the diffs: commit A refactored validation methods and renamed `validate_email` to `check_email_format` but didn't update all callers. Commit B is unrelated to the attribute error. Commit A is the culprit.
**Classification:** CODE BREAK, Medium confidence. Top suspect: commit A, but investigate B too.
**Culprit:** Commit A — renamed `validate_email` without updating all references
**Fix:** Update `test_user_api.py` and any other callers to use `check_email_format` instead of `validate_email`
