# CI Failure Grading Task

You are an independent grader evaluating an AI agent's CI failure classifications. The agent ("CI Culprit Scout") triages GitHub Actions failures and classifies them into categories. Your job is to independently classify each failure, then compare your answer against the agent's.

## Classification Definitions

- **CODE_BREAK**: A code change caused tests or builds to fail. Evidence: stack trace points to changed file, assertion failures in tests, compilation errors from new code, snapshot mismatches from code changes, lint violations in new code.
- **ENVIRONMENT**: CI configuration or tooling issue. Evidence: missing dependency (ModuleNotFoundError, missing binary), format/lint violation from CI enforcement (not from new code logic), wrong language version, missing PR label, GitHub token permission error (403), action version not found.
- **INFRA**: Infrastructure failure outside anyone's code or CI config. Evidence: Docker rate limit, OOM kill, DNS resolution failure, network timeout, disk full, GitHub 500 error, external service unavailable, runner environment broken.
- **INTERMITTENT**: Flaky test or transient failure. Evidence: same code passes and fails on different runs, timing-dependent assertions (off-by-one timestamps, wall-clock thresholds), race conditions, test timeouts unrelated to code changes, HTTP 502 from CDN.

## Key Distinctions

1. **CODE_BREAK vs ENVIRONMENT**: If a linter/formatter fails because *new code* doesn't meet style rules, that is CODE_BREAK (the developer wrote bad code). If CI config is *wrong* (e.g., wrong Python version in matrix, missing label requirement, token permissions), that is ENVIRONMENT.
2. **INFRA vs ENVIRONMENT**: INFRA is transient/external (DNS down, GitHub 500, Docker rate limit). ENVIRONMENT is deterministic/config (wrong version, missing dep, wrong permissions).
3. **INFRA vs INTERMITTENT**: Both can be transient. INFRA is infrastructure-level (network, disk, memory). INTERMITTENT is test-level (flaky assertions, timing races).
4. **CODE_BREAK vs INTERMITTENT**: If a test fails deterministically on the changed code (same failure every run), it is CODE_BREAK. If it sometimes passes and sometimes fails on the same code, it is INTERMITTENT.

## Grading Instructions

For each case:

1. Read the error message, failed job, branch, and context carefully
2. If a GitHub URL is provided, you may click through to verify (but the provided context should be sufficient)
3. Make YOUR OWN classification: CODE_BREAK, ENVIRONMENT, INFRA, or INTERMITTENT
4. Rate YOUR confidence: HIGH, MEDIUM, or LOW
5. Compare against the agent's classification
6. Mark as: **AGREE** (same category), **DISAGREE** (different category), or **AMBIGUOUS** (reasonable arguments for both)

## Output Format

Fill in this table for each case:

| ID | Repo | Your Classification | Your Confidence | Agent Classification | Match? | Notes |
|----|------|--------------------|-----------------|--------------------|--------|-------|

Then provide a summary:

```
Total cases: N
Agree: X (Y%)
Disagree: X (Y%)
Ambiguous: X (Y%)

Disagreements (list each with reasoning):
- Case ID: Your classification vs Agent's. Reasoning: ...
```

---

## Cases to Grade

### Case 1
- **Repo**: example-org/example-app (Python)
- **GitHub URL**: https://github.com/example-org/example-app/actions/runs/23381615160
- **Branch**: test/env-format-violation
- **Failed Job**: Backend Lint
- **Exit Code**: 1
- **Error Message**: E701 Multiple statements on one line (colon) in app/core/constants.py; I001 Import block is un-sorted or un-formatted in tests/core/test_data_validation.py; F401 pytest imported but unused. Found 4 errors.
- **Context**: PR #44. A commit introduced intentional format violations to test the triage agent. The ruff linter caught 4 style violations. Zero infra pattern matches.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 2
- **Repo**: example-org/example-app (Python)
- **GitHub URL**: https://github.com/example-org/example-app/actions/runs/23381710140
- **Branch**: test/flaky-timing-test
- **Failed Job**: Backend Tests
- **Exit Code**: 1
- **Error Message**: AssertionError: Operation took 69.6ms, exceeding 50ms threshold; AssertionError: Timing variance 24.6ms exceeds 15ms stability threshold
- **Context**: PR #45. A commit added timing-threshold assertions that are inherently flaky in CI. 2 failures out of 1565 tests (1563 passed, 2 skipped). Test name: test_timing_sensitivity. Zero infra pattern matches.
- **Agent Classification**: INTERMITTENT (HIGH confidence)

### Case 3
- **Repo**: example-org/example-app (Python)
- **GitHub URL**: https://github.com/example-org/example-app/actions/runs/23381712374
- **Branch**: test/env-missing-dependency
- **Failed Job**: Backend Tests
- **Exit Code**: 1
- **Error Message**: ModuleNotFoundError: No module named 'hypothesis'; ImportError while importing test module 'tests/core/test_data_validation.py'; ERROR collecting tests/core/test_data_validation.py
- **Context**: PR #46. A commit added an import of 'hypothesis' to a test file, but hypothesis is not in the project's dependencies. Tests failed at collection time (never ran). Zero infra pattern matches.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 4
- **Repo**: pydantic/pydantic (Python)
- **GitHub URL**: https://github.com/pydantic/pydantic/actions/runs/23342042776
- **Branch**: main
- **Failed Job**: Test Dify (main branch) on Python 3.12
- **Exit Code**: 1
- **Error Message**: AssertionError: assert False; AttributeError: 'NoneType' has no attribute 'get'
- **Context**: Third-party test run. 4 test failures in downstream Dify test suite caused by pydantic validation behavior changes on main. Not pydantic's own code but pydantic changes broke downstream compatibility. 4 failures out of 9036 tests.
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 5
- **Repo**: pydantic/pydantic (Python)
- **GitHub URL**: https://github.com/pydantic/pydantic/actions/runs/23342042776
- **Branch**: main
- **Failed Job**: Test FastAPI (main branch) on Python 3.9
- **Exit Code**: 1
- **Error Message**: incompatible with the project's Python requirement >=3.10
- **Context**: Third-party test run. FastAPI requires Python >=3.10 but CI matrix includes Python 3.9. Installation fails before any tests run. CI config/environment mismatch.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 6
- **Repo**: pydantic/pydantic (Python)
- **GitHub URL**: https://github.com/pydantic/pydantic/actions/runs/23342042776
- **Branch**: main
- **Failed Job**: Test SQLModel (main branch) on Python 3.9
- **Exit Code**: 1
- **Error Message**: incompatible with the project's Python requirement >=3.10
- **Context**: Third-party test run. Same as FastAPI case -- Python 3.9 vs >=3.10 requirement. Installation fails before tests.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 7
- **Repo**: pydantic/pydantic (Python)
- **GitHub URL**: https://github.com/pydantic/pydantic/actions/runs/23342042776
- **Branch**: main
- **Failed Job**: Test Semantic Kernel (main branch) on Python 3.11
- **Exit Code**: 1
- **Error Message**: ModuleNotFoundError: No module named 'dapr'
- **Context**: Third-party test run. Missing dependency 'dapr' in Semantic Kernel test environment. 8 errors during test collection, all ModuleNotFoundError for 'dapr'.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 8
- **Repo**: pydantic/pydantic (Python)
- **GitHub URL**: https://github.com/pydantic/pydantic/actions/runs/23371817109
- **Branch**: main
- **Failed Job**: Test py3.10 on deps matrix
- **Exit Code**: 1
- **Error Message**: ModuleNotFoundError: No module named 'hypothesis'
- **Context**: Dependencies Check workflow. Missing test dependency 'hypothesis'. The deps check workflow installs specific dep versions but doesn't include hypothesis, causing test collection to fail.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 9
- **Repo**: tiangolo/fastapi (Python)
- **GitHub URL**: https://github.com/fastapi/fastapi/actions/runs/23382225470
- **Branch**: fix/sse-newline-injection
- **Failed Job**: check-labels
- **Exit Code**: 1
- **Error Message**: Label check failed: required 1 of 'breaking', 'security', 'feature', 'bug'... but found 0.
- **Context**: PR missing required label. CI enforces that PRs must have at least one label from the required set. Process check, not a code or infra failure.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 10
- **Repo**: tiangolo/fastapi (Python)
- **GitHub URL**: https://github.com/fastapi/fastapi/actions/runs/23382225778
- **Branch**: refs/pull/15187/head
- **Failed Job**: Cleanup artifacts
- **Exit Code**: 1
- **Error Message**: gh: Resource not accessible by integration (HTTP 403)
- **Context**: Artifact cleanup step failed because GITHUB_TOKEN from a fork PR doesn't have permission to delete artifacts. CI workflow permissions config issue, not code.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 11
- **Repo**: tiangolo/fastapi (Python)
- **GitHub URL**: https://github.com/fastapi/fastapi/actions/runs/23382328426
- **Branch**: fix/sse-newline-injection
- **Failed Job**: check-labels
- **Exit Code**: 1
- **Error Message**: Label check failed: required 1 of 'breaking', 'security', 'feature', 'bug'... but found 0.
- **Context**: Different PR, same missing label issue as case 9. PR label requirement not met.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 12
- **Repo**: astral-sh/ruff (Rust)
- **GitHub URL**: https://github.com/astral-sh/ruff/actions/runs/23381838975
- **Branch**: shaygan-yield-return-type
- **Failed Job**: cargo test (linux, release)
- **Exit Code**: 1
- **Error Message**: unexpected error: invalid-return-type; snapshot assertion failed -- return_type.md snapshot mismatch
- **Context**: PR introduces changes to yield/return type checking. Tests fail with unexpected invalid-return-type errors and snapshot mismatches. Line numbers shifted in test output. 327 passed, 2 failed. Same failure on both Ubuntu and Windows runners.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 13
- **Repo**: astral-sh/ruff (Rust)
- **GitHub URL**: https://github.com/astral-sh/ruff/actions/runs/23381838975
- **Branch**: shaygan-yield-return-type
- **Failed Job**: cargo test (windows, release)
- **Exit Code**: 1
- **Error Message**: snapshot assertion failed -- return_type.md - Generator functions - Synchronous
- **Context**: Same snapshot assertion failure as case 12 but on Windows (self-hosted runner). Cross-platform consistency confirms it's a code issue, not platform-specific.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 14
- **Repo**: astral-sh/ruff (Rust)
- **GitHub URL**: https://github.com/astral-sh/ruff/actions/runs/23382982496
- **Branch**: micha/type-ignore-namespaced
- **Failed Job**: prek
- **Exit Code**: 1
- **Error Message**: Files were modified by following hooks: Failed
- **Context**: Pre-commit hook (prek) found files that need reformatting. The code works but doesn't pass the formatter check. Style violation, not a code bug.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 15
- **Repo**: astral-sh/ruff (Rust)
- **GitHub URL**: https://github.com/astral-sh/ruff/actions/runs/23382982496
- **Branch**: micha/type-ignore-namespaced
- **Failed Job**: cargo test (linux)
- **Exit Code**: 1
- **Error Message**: unresolved-attribute: Attribute 'group' is not defined on 'None'
- **Context**: The 'Dogfood ty on the scripts directory' step fails because the PR's type checker changes cause a new type error to be flagged in the scripts directory. The PR branch changes type-ignore handling.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 16
- **Repo**: astral-sh/ruff (Rust)
- **GitHub URL**: https://github.com/astral-sh/ruff/actions/runs/23382982496
- **Branch**: micha/type-ignore-namespaced
- **Failed Job**: benchmarks instrumented ty (attrs|hydra|datetype)
- **Exit Code**: 101
- **Error Message**: failed to execute the benchmark process: exit code: 101
- **Context**: Benchmark process exits with 101 (Rust panic). Same PR branch as the dogfood failure. The type checker changes likely cause the benchmark harness to panic.
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 17
- **Repo**: astral-sh/ruff (Rust)
- **GitHub URL**: https://github.com/astral-sh/ruff/actions/runs/23383343374
- **Branch**: micha/type-ignore-namespaced
- **Failed Job**: benchmarks instrumented ty (attrs|hydra|datetype)
- **Exit Code**: 101
- **Error Message**: failed to execute the benchmark process: exit code: 101
- **Context**: Same benchmark crash on a later SHA of the same PR branch. Same root cause as case 16.
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 18
- **Repo**: tokio-rs/tokio (Rust)
- **GitHub URL**: https://github.com/tokio-rs/tokio/actions/runs/23362722237
- **Branch**: unknown
- **Failed Job**: test all crates (macos-latest)
- **Exit Code**: 101
- **Error Message**: error: function `prewarm_fd_table` is never used [dead_code]; with RUSTFLAGS=-Dwarnings this lint becomes a hard error
- **Context**: New example file prewarm-fd-table.rs has unused function. With -Dwarnings, dead_code lint becomes a compile error. Clear code issue.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 19
- **Repo**: etcd-io/etcd (Go)
- **GitHub URL**: https://github.com/etcd-io/etcd/actions/runs/23368222964
- **Branch**: unknown
- **Failed Job**: Measure TestGrid Flakiness
- **Exit Code**: 1
- **Error Message**: dial tcp: lookup testgrid-data.k8s.io on 127.0.0.53:53: no such host
- **Context**: DNS resolution failure for testgrid-data.k8s.io. External service unavailable. The Go/Linux DNS error format 'no such host' is a textbook infrastructure failure.
- **Agent Classification**: INFRA (HIGH confidence)

### Case 20
- **Repo**: vercel/next.js (JavaScript)
- **GitHub URL**: https://github.com/vercel/next.js/actions/runs/23381251772
- **Branch**: unknown
- **Failed Job**: build-native / build
- **Exit Code**: 1
- **Error Message**: CI approval gate not checked -- validate-job.sh exits 1 when no maintainer-approved comment found
- **Context**: PR from external contributor didn't have CI approval. The validate-job.sh script checks for a maintainer-approved comment and exits 1 when not found. Also had a secondary 409 Conflict artifact error.
- **Agent Classification**: ENVIRONMENT (MEDIUM confidence)

### Case 21
- **Repo**: pytorch/pytorch (Python)
- **GitHub URL**: https://github.com/pytorch/pytorch/actions/runs/23383499177
- **Branch**: unknown
- **Failed Job**: windows-arm64-build-test / test
- **Exit Code**: 1
- **Error Message**: OSError: Error loading "...aoti_custom_ops.dll" or one of its dependencies
- **Context**: DLL load failure on Windows ARM64. aoti_custom_ops.dll failed to load. Could be build system issue (DLL not compiled correctly for ARM64) or platform environment issue (missing Visual C++ runtime). Ambiguous case.
- **Agent Classification**: ENVIRONMENT (MEDIUM confidence)

### Case 22
- **Repo**: denoland/deno (Rust)
- **GitHub URL**: https://github.com/denoland/deno/actions/runs/23380128129
- **Branch**: unknown
- **Failed Job**: build debug windows-x86_64
- **Exit Code**: 1
- **Error Message**: error[E0308]: mismatched types -- 4 type mismatch errors in deno_node crate
- **Context**: Rust type mismatch errors. Code compiles on Linux/macOS but not Windows. Platform-specific code bug. Matrix analysis: Linux (pass), macOS (pass), Windows x86_64 (fail), Windows aarch64 (fail).
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 23
- **Repo**: containerd/containerd (Go)
- **GitHub URL**: https://github.com/containerd/containerd/actions/runs/23382090195
- **Branch**: unknown
- **Failed Job**: CRI-in-UserNS (cgroupfs)
- **Exit Code**: 1
- **Error Message**: go.mod requires go >= 1.26.0 but Docker base image has golang:1.25.8; Error: building at STEP "RUN DESTDIR=/build /install-cni": while running runtime: exit status 1
- **Context**: Go version mismatch in Docker build. The PR bumped Go version requirements but the Dockerfile wasn't updated. All CRI-in-UserNS and Linux Integration jobs failed (8 jobs). Cross-build and binary jobs passed (used different Go version).
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 24
- **Repo**: aquasecurity/trivy (Go)
- **GitHub URL**: https://github.com/aquasecurity/trivy/actions/runs/23367919813
- **Branch**: unknown
- **Failed Job**: Scan Go vulnerabilities
- **Exit Code**: 1
- **Error Message**: Unable to resolve action `aquasecurity/trivy-action@0.19.0`, unable to find version `0.19.0`
- **Context**: GitHub Actions failed during action resolution phase, before any workflow step executed. The trivy-action version 0.19.0 does not exist. CI config references a non-existent action version.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 25
- **Repo**: microsoft/vscode (TypeScript)
- **GitHub URL**: https://github.com/microsoft/vscode/actions/runs/23384145277
- **Branch**: unknown
- **Failed Job**: Windows / Electron
- **Exit Code**: 1
- **Error Message**: TypeError: Cannot read properties of undefined (reading 'debug') -- in NoneExecuteStrategy
- **Context**: 2 out of 19,564 tests failing. Both in NoneExecuteStrategy. New code has a bug where _log is called before the logger is initialized. 24K-line log. Deterministic failure (same new code on all platforms would fail).
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 26
- **Repo**: django/django (Python)
- **GitHub URL**: https://github.com/django/django/actions/runs/23385158205
- **Branch**: fix/rfc-2231-lookup-crash
- **Failed Job**: Windows, SQLite, Python 3.14
- **Exit Code**: 1
- **Error Message**: LookupError: unknown encoding: BOGUS in test_malformed_multipart_header
- **Context**: PR branch introduced a BadRequest raise in parse_header_parameters() but the test test_malformed_multipart_header expected different behavior. 1 real failure out of 19,070 tests. Parser extracted 140 'errors' (most were test names containing 'error').
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 27
- **Repo**: django/django (Python)
- **GitHub URL**: https://github.com/django/django/actions/runs/23385081755
- **Branch**: unknown
- **Failed Job**: check-commit-suffix
- **Exit Code**: 1
- **Error Message**: Commit message doesn't end with a period
- **Context**: Commit message lint failure. Not a code bug, not infra. Convention violation enforced by CI.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 28
- **Repo**: spring-projects/spring-boot (Java)
- **GitHub URL**: https://github.com/spring-projects/spring-boot/actions/runs/23361531966
- **Branch**: unknown
- **Failed Job**: Build Pull Request
- **Exit Code**: 1
- **Error Message**: ContainerFetchException / DockerClientException via Testcontainers; unable to delete image (cannot be forced) - image is being used by running container
- **Context**: SniIntegrationTests failed with Docker container conflict. Testcontainers Docker issues in CI runner. This is a CI environment issue, not a code change.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 29
- **Repo**: spring-projects/spring-boot (Java)
- **GitHub URL**: https://github.com/spring-projects/spring-boot/actions/runs/23343639866
- **Branch**: unknown
- **Failed Job**: Build and Deploy Documentation
- **Exit Code**: 1
- **Error Message**: rsync error: some files/attrs were not transferred (code 23); failed to set permissions... No such file or directory
- **Context**: rsync deployment failure during docs deploy. Classification was INFRA. 201 'errors' extracted because documentation output lists files with 'error' in class names.
- **Agent Classification**: INFRA (HIGH confidence)

### Case 30
- **Repo**: laravel/framework (PHP)
- **GitHub URL**: https://github.com/laravel/framework/actions/runs/23379506344
- **Branch**: env-set
- **Failed Job**: PHP 8.3 - PHPUnit 12.5.8 - prefer-stable
- **Exit Code**: 1
- **Error Message**: Output does not contain 'Key/value pair detected, extracted value automatically.' -- 3 EnvironmentSetCommand test failures
- **Context**: PR branch 'env-set' introduced EnvironmentSetCommand and 3 tests fail with output assertion mismatch. 3 failures out of 13,319 tests.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 31
- **Repo**: laravel/framework (PHP)
- **GitHub URL**: https://github.com/laravel/framework/actions/runs/23367872739
- **Branch**: unknown
- **Failed Job**: PHP 8.4 - PHPUnit 13.0.3 - prefer-stable - Windows
- **Exit Code**: 1
- **Error Message**: Failed asserting that 1774052800 matches expected 1774052799 -- CacheMemcachedStoreTest::testTouchMethodProperlyCallsMemcache
- **Context**: Off-by-one second in timestamp comparison. Classic time-sensitive test flake. 1 failure out of 13,012 tests. Windows-specific.
- **Agent Classification**: INTERMITTENT (HIGH confidence)

### Case 32
- **Repo**: biomejs/biome (Rust)
- **GitHub URL**: https://github.com/biomejs/biome/actions/runs/23385915639
- **Branch**: port-no-redundant-roles-html-v2
- **Failed Job**: Test (depot-ubuntu-24.04-arm-16)
- **Exit Code**: 1
- **Error Message**: 8 snapshot tests fail in biome_html_analyze::spec_tests -- new no_redundant_roles rule snapshots don't match expected output
- **Context**: PR adds no_redundant_roles lint rule for HTML. 8 failures, 147 passed. The real failures were 8 snapshot mismatches.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 33
- **Repo**: biomejs/biome (Rust)
- **GitHub URL**: https://github.com/biomejs/biome/actions/runs/23385616144
- **Branch**: port-no-redundant-roles-html-v2
- **Failed Job**: autofix
- **Exit Code**: 1
- **Error Message**: autofix.ci detected modified file eslint_any_rule_to_biome.rs -- pre-step runner error
- **Context**: The autofix.ci job detected that codegen produced a modified file. The 'failure' is just autofix.ci committing the fix. Unusual case where the job is designed to 'fail' when it needs to commit.
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 34
- **Repo**: sveltejs/svelte (TypeScript)
- **GitHub URL**: https://github.com/sveltejs/svelte/actions/runs/23367518557
- **Branch**: fix/memory-leak-destroy-effect-boundary
- **Failed Job**: Lint
- **Exit Code**: 1
- **Error Message**: error TS7031: Binding element 'assert' implicitly has an 'any' type -- in _config.js test file
- **Context**: PR added a test file with untyped destructured parameters. TypeScript strict mode rejects this. 7 errors extracted, all meaningful, all pointing to the same file.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 35
- **Repo**: sveltejs/svelte (TypeScript)
- **GitHub URL**: https://github.com/sveltejs/svelte/actions/runs/23360297608
- **Branch**: group-sync-statements-fix
- **Failed Job**: Tests (24, ubuntu-latest)
- **Exit Code**: 1
- **Error Message**: 76 test failures across async-related runtime tests (async-attachment, async-await-block, async-derived, etc.)
- **Context**: PR branch 'group-sync-statements-fix' caused 76 test failures, all in async-related runtime tests. A change to sync-statement grouping broke async features.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 36
- **Repo**: jekyll/jekyll (Ruby)
- **GitHub URL**: https://github.com/jekyll/jekyll/actions/runs/22960939040
- **Branch**: unknown
- **Failed Job**: Run Tests (Ruby 3.4)
- **Exit Code**: 1
- **Error Message**: --profile flag no longer supported by minitest; Rakefile/test config bug
- **Context**: Minitest removed support for the --profile flag. The test runner configuration references it but it no longer exists. Deterministic failure.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 37
- **Repo**: elixir-lang/elixir (Elixir)
- **GitHub URL**: https://github.com/elixir-lang/elixir/actions/runs/23157207689
- **Branch**: unknown
- **Failed Job**: Ubuntu 24.04, OTP 28.1 (deterministic)
- **Exit Code**: 1
- **Error Message**: 1 test timed out (60s) in compile.elixir_test.exs; timeout in lock acquisition
- **Context**: 909 out of 910 tests passed. Single test timed out during lock acquisition. Classic intermittent/flaky behavior.
- **Agent Classification**: INTERMITTENT (MEDIUM confidence)

### Case 38
- **Repo**: pallets/flask (Python)
- **GitHub URL**: https://github.com/pallets/flask/actions/runs/23248902945
- **Branch**: unknown
- **Failed Job**: Development Versions
- **Exit Code**: 1
- **Error Message**: AssertionError in test_environ_for_valid_idna_completes
- **Context**: 1 failed, 493 passed. Assertion failure in a specific test. Deterministic code issue.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 39
- **Repo**: moby/moby (Go)
- **GitHub URL**: https://github.com/moby/moby/actions/runs/23377260651
- **Branch**: unknown
- **Failed Job**: run (graphdriver) / unit-test
- **Exit Code**: 1
- **Error Message**: failed to connect to docker API at npipe:////./pipe/docker_engine -- Docker daemon not running
- **Context**: Docker daemon not running on Windows runner. The test requires Docker to be running but the runner environment doesn't have it available.
- **Agent Classification**: INFRA (HIGH confidence)

### Case 40
- **Repo**: apache/flink (Java)
- **GitHub URL**: https://github.com/apache/flink/actions/runs/23370421704
- **Branch**: unknown
- **Failed Job**: Build Python Wheels on macos
- **Exit Code**: 1
- **Error Message**: ModuleNotFoundError: No module named 'pkg_resources' -- Python 3.9 + setuptools 82.x incompatibility on macOS
- **Context**: cibuildwheel version mismatch. Python 3.9 with setuptools 82.x doesn't have pkg_resources. Environment/dependency setup issue.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 41
- **Repo**: opencv/opencv (C++)
- **GitHub URL**: https://github.com/opencv/opencv/actions/runs/23371279209
- **Branch**: unknown
- **Failed Job**: docs / BuildAndTest
- **Exit Code**: 1
- **Error Message**: 5 test failures out of 603 passed; Patch size default limit exceeded
- **Context**: Test failures and patch size limit exceeded errors from code changes in the PR. 2 failed steps.
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 42
- **Repo**: webpack/webpack (JavaScript)
- **GitHub URL**: https://github.com/webpack/webpack/actions/runs/23385050846
- **Branch**: unknown
- **Failed Job**: lint
- **Exit Code**: 1
- **Error Message**: TS2307: Cannot find module './benchmarkCases/_helpers/benchmark.worker.mjs'; TS2339: Property 'run' does not exist on type 'Worker_2'
- **Context**: PR introduced TypeScript errors. Missing module reference and property type error. Clear code issue.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 43
- **Repo**: rust-lang/cargo (Rust)
- **GitHub URL**: https://github.com/rust-lang/cargo/actions/runs/23375367175
- **Branch**: unknown
- **Failed Job**: Tests Linux aarch64 nightly
- **Exit Code**: 1
- **Error Message**: FAILED. 4157 passed; 1 failed; 16 ignored -- specific test regression on nightly
- **Context**: 1 test failed out of 4157. Specific test regression. Deterministic failure on nightly toolchain.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 44
- **Repo**: flutter/flutter (Dart)
- **GitHub URL**: https://github.com/flutter/flutter/actions/runs/23357114346
- **Branch**: unknown
- **Failed Job**: coverage
- **Exit Code**: 1
- **Error Message**: Flutter SDK version is 0.0.0-unknown; version solving failed because webview_flutter_wkwebview 3.24.0 requires Flutter SDK >=3.35.0
- **Context**: CI checkout produced an unversioned SDK (0.0.0-unknown). Version solving failed because packages require specific Flutter SDK versions. Environment issue.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 45
- **Repo**: apache/spark (Scala)
- **GitHub URL**: https://github.com/apache/spark/actions/runs/23382415560
- **Branch**: unknown
- **Failed Job**: Build modules: pyspark-sql...
- **Exit Code**: 1
- **Error Message**: TypeError: expected str, got int object -- 4 test errors in ArtifactTests (test_add_archive, test_add_file, test_add_pyfile, test_add_zipped_package)
- **Context**: PyPy 3.11 compatibility issue. 4 test failures in ArtifactTests with TypeError.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 46
- **Repo**: llvm/llvm-project (C++)
- **GitHub URL**: https://github.com/llvm/llvm-project/actions/runs/22331775285
- **Branch**: 1bbmax
- **Failed Job**: Build and Test Linux
- **Exit Code**: 1
- **Error Message**: no member named 'getBasicBlockCount' in 'llvm::Function' -- compilation error in InstCount.cpp
- **Context**: The PR added a call to F.getBasicBlockCount() but the method doesn't exist on llvm::Function. Clear compiler error referencing a non-existent member function.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 47
- **Repo**: SeleniumHQ/selenium (Java)
- **GitHub URL**: https://github.com/SeleniumHQ/selenium/actions/runs/23368197844
- **Branch**: trunk
- **Failed Job**: Python / Remote Tests / Integration Tests Remote
- **Exit Code**: 1
- **Error Message**: SessionNotCreatedException: session not created: Chrome instance exited -- chrome_launcher_tests-chrome-remote failed 3/3 attempts
- **Context**: 122 out of 123 tests passed. Chrome session creation failed deterministically (3/3 attempts). 314 errors extracted, most are fluxbox window manager config warnings. On trunk branch.
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 48
- **Repo**: gradle/gradle (Java)
- **GitHub URL**: https://github.com/gradle/gradle/actions/runs/23383657722
- **Branch**: eskatos/9.6/user-input-client-oom
- **Failed Job**: base-services, build-events, ... (Unit Test)
- **Exit Code**: 1
- **Error Message**: GroovyRuntimeException at OutputEventRendererTest.groovy:45 -- 33 tests failed in OutputEventRendererTest
- **Context**: Commit was 'Fix client OOM when buffering output during user input prompt'. The OOM fix changed output event rendering, breaking 33 OutputEventRendererTest cases.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 49
- **Repo**: symfony/symfony (PHP)
- **GitHub URL**: https://github.com/symfony/symfony/actions/runs/23385390269
- **Branch**: add-multiple-source-merge-mapping
- **Failed Job**: Unit Tests (8.4, high-deps)
- **Exit Code**: 1
- **Error Message**: Fatal error: Premature end of PHP process -- ObjectMapperTest::testObjectMapper in FrameworkBundle
- **Context**: The commit 'Add multiple source merge mapping' caused the ObjectMapper test to crash the PHP process (segfault or OOM). New ObjectMapper mapping logic crashes during test.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 50
- **Repo**: rails/rails (Ruby)
- **GitHub URL**: https://github.com/rails/rails/actions/runs/23252395722
- **Branch**: batch-create-table
- **Failed Job**: rails-new-docker
- **Exit Code**: 1
- **Error Message**: NameError: undefined local variable or method 'table_name' for an instance of ActiveRecord::ConnectionAdapters::SQLite3Adapter -- in DROP TABLE
- **Context**: Commit 'Batch SQL statements when creating tables' introduced a variable scope bug where table_name is not defined. Error even says 'Did you mean? table_names'. Classic Ruby NameError from refactoring.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 51
- **Repo**: shopify/liquid (Ruby)
- **GitHub URL**: https://github.com/shopify/liquid/actions/runs/unknown
- **Branch**: bare-bracket-self-keyword
- **Failed Job**: Test Ruby 4 --strict
- **Exit Code**: 1
- **Error Message**: Liquid::SyntaxError: Unknown tag 'self'
- **Context**: New feature on bare-bracket-self-keyword branch introduced a syntax error caught by tests. Clear code issue.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 52
- **Repo**: mastodon/mastodon (Ruby)
- **GitHub URL**: https://github.com/mastodon/mastodon/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: test (3.2)
- **Exit Code**: 1
- **Error Message**: can't add a new key into hash during iteration (RuntimeError) in ActiveRecord connection_pool
- **Context**: Concurrent hash mutation bug in app code on feature branch. RuntimeError from modifying a hash while iterating.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 53
- **Repo**: scrapy/scrapy (Python)
- **GitHub URL**: https://github.com/scrapy/scrapy/actions/runs/unknown
- **Branch**: await-persist-file
- **Failed Job**: checks (3.13, pylint)
- **Exit Code**: 8
- **Error Message**: pylint: FAIL code 8 -- pylint found violations in code
- **Context**: pylint found refactor/convention issues on the await-persist-file branch. Exit code 8 indicates refactor/convention violations.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 54
- **Repo**: httpie/cli (Python)
- **GitHub URL**: https://github.com/httpie/cli/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: coverage
- **Exit Code**: 1
- **Error Message**: AssertionError in test_encoding.py -- Big5 charset detection tests failing, encoding mismatch
- **Context**: Big5 charset detection tests fail with encoding mismatch between expected and actual output.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 55
- **Repo**: grafana/loki (Go)
- **GitHub URL**: https://github.com/grafana/loki/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: Run dataobj-engine/instant/local
- **Exit Code**: 1
- **Error Message**: Max difference between 335 and 247 allowed is 1e-05, but difference was 88
- **Context**: LogQL correctness benchmark assertions failing. Numerical results diverge significantly between expected and actual values.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 56
- **Repo**: traefik/traefik (Go)
- **GitHub URL**: https://github.com/traefik/traefik/actions/runs/unknown
- **Branch**: fix/postgres-tls
- **Failed Job**: test-unit
- **Exit Code**: 1
- **Error Message**: panic: close of nil channel -- in pkg/middlewares/tcp/inflightconn
- **Context**: Nil channel bug on fix/postgres-tls branch. Panic from closing a nil channel in TCP middleware.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 57
- **Repo**: starship/starship (Rust)
- **GitHub URL**: https://github.com/starship/starship/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: Compile
- **Exit Code**: 1
- **Error Message**: error[E0277]: the trait bound '!: serde::de::DeserializeOwned' is not satisfied
- **Context**: Dependency update (jsonc-parser v0.32.1 via Renovate) broke trait bounds. Compile failure from dependency compatibility issue.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 58
- **Repo**: swc-project/swc (Rust)
- **GitHub URL**: https://github.com/swc-project/swc/actions/runs/unknown
- **Branch**: main
- **Failed Job**: Test swc_ecma_minifier
- **Exit Code**: 1
- **Error Message**: test terser_reduce_vars_redefine_farg_3 ... FAILED -- assertion `left != right` failed in minifier
- **Context**: 1 out of 468 tests failing on main. Assertion failure in minifier test.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 59
- **Repo**: quarkusio/quarkus (Java)
- **GitHub URL**: https://github.com/quarkusio/quarkus/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: Knative Integration Tests
- **Exit Code**: 1
- **Error Message**: NoSuchKey: kubernetes-release/release/v1.33.2/bin/linux/amd64/kubectl -- kubectl v1.33.2 doesn't exist yet in GCS
- **Context**: External dependency unavailable. The kubectl version v1.33.2 has not been released yet to GCS. Infrastructure failure -- external resource not found.
- **Agent Classification**: INFRA (HIGH confidence)

### Case 60
- **Repo**: micronaut-projects/micronaut-core (Java)
- **GitHub URL**: https://github.com/micronaut-projects/micronaut-core/actions/runs/unknown
- **Branch**: fix-10587-preserve-nested-map-keys
- **Failed Job**: build (25)
- **Exit Code**: 1
- **Error Message**: error: reference not found -- in Client.java javadoc -- broken javadoc references
- **Context**: PR branch introduces code with broken javadoc references. Compilation error from javadoc validation.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 61
- **Repo**: prisma/prisma (TypeScript)
- **GitHub URL**: https://github.com/prisma/prisma/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: run_tests / Lint
- **Exit Code**: 1
- **Error Message**: pnpm audit --prod found 1 high vulnerability in dependency
- **Context**: Security audit found a high vulnerability. Effect AsyncLocalStorage context lost/contaminated.
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 62
- **Repo**: Effect-TS/effect (TypeScript)
- **GitHub URL**: https://github.com/Effect-TS/effect/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: Test (Node 2/4)
- **Exit Code**: 1
- **Error Message**: FAIL @effect/sql-pg test/SqlPersistedQueue.test.ts -- Error: Hook timed out in 30000ms
- **Context**: PostgreSQL connection timeout in test hook. Classic flaky behavior -- database connection timeouts are environment-dependent. 30-second hook timeout.
- **Agent Classification**: INTERMITTENT (MEDIUM confidence)

### Case 63
- **Repo**: godotengine/godot (C++)
- **GitHub URL**: https://github.com/godotengine/godot/actions/runs/unknown
- **Branch**: should_ignore_device_deprecated
- **Failed Job**: Linux / Editor w/ Mono
- **Exit Code**: 1
- **Error Message**: ERROR: Validate extension JSON: Missing field in current API; .NET Assemblies not found
- **Context**: API schema validation failures on feature branch. API validation detects missing fields in current API definition.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 64
- **Repo**: bitcoin/bitcoin (C++)
- **GitHub URL**: https://github.com/bitcoin/bitcoin/actions/runs/unknown
- **Branch**: 26290
- **Failed Job**: test ancestor commits
- **Exit Code**: 1
- **Error Message**: wallet_basic.py Failed -- test_runner.py returned non-zero exit status 1
- **Context**: Per-commit rebase testing. wallet_basic.py test failed during ancestor commit testing on branch 26290.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 65
- **Repo**: composer/composer (PHP)
- **GitHub URL**: https://github.com/composer/composer/actions/runs/unknown
- **Branch**: ai-doc
- **Failed Job**: PHPStan (8.4, true)
- **Exit Code**: 1
- **Error Message**: Only booleans are allowed in an if condition, string given -- PHPStan found 9 type errors
- **Context**: Static analysis failure. PHPStan found 9 type errors on the ai-doc branch. Type safety violations in PHP code.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 66
- **Repo**: typelevel/cats (Scala)
- **GitHub URL**: https://github.com/typelevel/cats/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: Test (ubuntu, 2.13, graalvm@21)
- **Exit Code**: 1
- **Error Message**: Failed tests: cats.data.NonEmptyListDoctest -- sbt.TestsFailedException; 1/899 doctest failed
- **Context**: Doctest example out of date. Summary said '14349 passed, 0 failed' but sbt said 'Tests unsuccessful'. A separate doctest run failed 1/899 tests.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 67
- **Repo**: dart-lang/sdk (Dart)
- **GitHub URL**: https://github.com/dart-lang/sdk/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: Analyze (actions)
- **Exit Code**: 1
- **Error Message**: remote: Internal Server Error; fatal: unable to access 'https://github.com/dart-lang/sdk/': The requested URL returned error: 500
- **Context**: GitHub 500 error on git fetch. Retried 3 times, all failed. GitHub infrastructure outage causing clone failure.
- **Agent Classification**: INFRA (HIGH confidence)

### Case 68
- **Repo**: haskell/cabal (Haskell)
- **GitHub URL**: https://github.com/haskell/cabal/actions/runs/unknown
- **Branch**: unknown
- **Failed Job**: Test ARM binary
- **Exit Code**: 1
- **Error Message**: The program 'happy' is required but it could not be found; Failed to build exe:alex from alex-3.5.4.1
- **Context**: Missing 'happy' parser generator on ARM runner. Build tool required but not installed on the CI runner.
- **Agent Classification**: INFRA (HIGH confidence)

### Case 69
- **Repo**: absinthe-graphql/absinthe (Elixir)
- **GitHub URL**: https://github.com/absinthe-graphql/absinthe/actions/runs/unknown
- **Branch**: main
- **Failed Job**: Elixir 1.18 / OTP 27
- **Exit Code**: 2
- **Error Message**: warning: variable "resolution" is unused -- mix dialyzer exit code 2
- **Context**: Unused variables and type analysis failures from mix dialyzer on main branch. Warnings treated as errors.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 70
- **Repo**: Alamofire/Alamofire (Swift)
- **GitHub URL**: https://github.com/Alamofire/Alamofire/actions/runs/unknown
- **Branch**: change/fileID
- **Failed Job**: Catalyst 16.1
- **Exit Code**: 65
- **Error Message**: xcodebuild exit code 65 -- Swift 6 Sendable conformance warnings treated as errors
- **Context**: All 56 tests passed but xcodebuild exited 65. Swift 6 Sendable conformance warnings ('this is an error in the Swift 6 language mode') on change/fileID branch. Required understanding Swift 6 language mode.
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 71
- **Repo**: SeleniumHQ/selenium (Java)
- **GitHub URL**: https://github.com/SeleniumHQ/selenium/actions/runs/23368197844
- **Branch**: trunk
- **Failed Job**: CI (various browser tests)
- **Exit Code**: 1
- **Error Message**: FLAKY: //py:test/selenium/webdriver/common/interactions_tests-chrome (Summary); NoSuchElementException: Unable to locate element: [id="infodiv"]
- **Context**: Intermittent eval. 31% failure rate on trunk. Bazel marks tests as FLAKY. NoSuchElementException is a timing issue. GitHub history shows mixed pass/fail. Same run as case 47 but analyzed for intermittent detection capability.
- **Agent Classification**: INTERMITTENT (HIGH confidence)

### Case 72
- **Repo**: python/cpython (Python)
- **GitHub URL**: https://github.com/python/cpython/actions/runs/23383354724
- **Branch**: main
- **Failed Job**: Configure host Python
- **Exit Code**: 1
- **Error Message**: curl: (22) The requested URL returned error: 502 -- retried 5 times, all returned 502
- **Context**: HTTP 502 from GitHub Releases CDN. External CDN transient failure. Retried 5 times, all 502. 25% failure rate on main with passes interspersed.
- **Agent Classification**: INTERMITTENT (HIGH confidence)

### Case 73
- **Repo**: denoland/deno (Rust)
- **GitHub URL**: https://github.com/denoland/deno/actions/runs/23376111505
- **Branch**: main
- **Failed Job**: Clone submodule ./tests/util/std
- **Exit Code**: 1
- **Error Message**: fatal: unable to access 'https://github.com/denoland/deno_std/': Could not resolve host: github.com
- **Context**: DNS resolution failure for github.com during submodule clone. 15% failure rate with passes interspersed. Runner DNS hiccup, not a code problem.
- **Agent Classification**: INFRA (HIGH confidence)

### Case 74
- **Repo**: rust-lang/rust (Rust)
- **GitHub URL**: https://github.com/rust-lang/rust/actions/runs/21360504427
- **Branch**: master
- **Failed Job**: PR - x86_64-gnu-tools
- **Exit Code**: 1
- **Error Message**: Parser test failures in multiple test files; 4 other jobs cancelled
- **Context**: 47% failure rate on master. Failures cluster in time (6 consecutive failures). Borderline between INTERMITTENT and CODE_BREAK. High failure rate suggests periodic code breaks on a fast-moving branch.
- **Agent Classification**: CODE_BREAK (MEDIUM confidence)

### Case 75
- **Repo**: microsoft/playwright (TypeScript)
- **GitHub URL**: https://github.com/microsoft/playwright/actions/runs/23370374079
- **Branch**: main
- **Failed Job**: Publish Test Results
- **Exit Code**: 1
- **Error Message**: Error: No report files found in /home/runner/work/playwright/playwright/all-blob-reports
- **Context**: Missing blob report artifacts. The upstream test workflow didn't produce reports. 28% failure rate on main with passes interspersed. Timing/dependency issue between workflows.
- **Agent Classification**: INTERMITTENT (HIGH confidence)

### Case 76
- **Repo**: vitejs/vite (TypeScript)
- **GitHub URL**: https://github.com/vitejs/vite/actions/runs/23383839084
- **Branch**: docs-clarify-build-caching
- **Failed Job**: Semantic Pull Request
- **Exit Code**: 1
- **Error Message**: subject 'Clarify production build caching' didn't match the configured pattern -- uppercase first character
- **Context**: PR title convention violation. Semantic PR check requires lowercase first character. Process/config check, not code.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 77
- **Repo**: prometheus/prometheus (Go)
- **GitHub URL**: https://github.com/prometheus/prometheus/actions/runs/23359430382
- **Branch**: fix/17925-sample-union-type
- **Failed Job**: Go tests on Windows
- **Exit Code**: 1
- **Error Message**: timed out, some events are skipped; FAIL tsdb (600s timeout)
- **Context**: Windows Go tests hit a 600s timeout in tsdb package. Windows-specific flaky test pattern. The PR is 'fix/17925-sample-union-type' which is unrelated to tsdb/kubernetes test infrastructure.
- **Agent Classification**: INTERMITTENT (MEDIUM confidence)

### Case 78
- **Repo**: biomejs/biome (Rust)
- **GitHub URL**: https://github.com/biomejs/biome/actions/runs/23386462715
- **Branch**: port-no-redundant-roles-html-v2
- **Failed Job**: Lint project
- **Exit Code**: 1
- **Error Message**: use of a disallowed method: str::to_ascii_lowercase; could not compile biome_html_analyze
- **Context**: PR code uses str::to_ascii_lowercase which is in the project's clippy disallowed_methods list. Classic code-break -- PR code doesn't meet project lint requirements.
- **Agent Classification**: CODE_BREAK (HIGH confidence)

### Case 79
- **Repo**: docker/compose (Go)
- **GitHub URL**: https://github.com/docker/compose/actions/runs/23387008668
- **Branch**: refs/pull/13653/head
- **Failed Job**: Cleanup artifacts
- **Exit Code**: 1
- **Error Message**: gh: Resource not accessible by integration (HTTP 403)
- **Context**: Same pattern as fastapi-artifact-403. GitHub token from fork PR doesn't have permission to delete artifacts. CI permissions issue.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 80
- **Repo**: pydantic/pydantic (Python)
- **GitHub URL**: https://github.com/pydantic/pydantic/actions/runs/23379245553
- **Branch**: main
- **Failed Job**: Third party tests (multiple jobs)
- **Exit Code**: 1
- **Error Message**: Multiple third-party test failures across FastAPI, SQLModel, Semantic Kernel -- Python version and dependency issues
- **Context**: Scheduled third-party test run on main. Same categories of failures as run 23342042776 -- Python version incompatibilities and missing dependencies in downstream projects.
- **Agent Classification**: ENVIRONMENT (HIGH confidence)

### Case 81
- **Repo**: django/django (Python)
- **GitHub URL**: https://github.com/django/django/actions/runs/23385158205
- **Branch**: fix/rfc-2231-lookup-crash
- **Failed Job**: Windows, SQLite, Python 3.14
- **Exit Code**: 1
- **Error Message**: LookupError: unknown encoding: BOGUS -- test_malformed_multipart_header
- **Context**: Same run as case 26 but from the labeled-fixtures eval set. Ground truth label from manual review confirms CODE_BREAK. PR branch fix/rfc-2231-lookup-crash introduces test failure.
- **Agent Classification**: CODE_BREAK (HIGH confidence)
