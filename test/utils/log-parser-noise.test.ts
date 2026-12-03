import { describe, it, expect } from "bun:test";
import { parseErrors } from "../../src/utils/log-parser";

// =============================================================================
// Test 1: Django-style Python test output
// =============================================================================
// Simulates a large Django/pytest run where many test FILES and test FUNCTIONS
// have "error", "fail", "exception" in their names — but the tests PASS.
// Only ONE real failure exists.
const DJANGO_FIXTURE = `============================= test session starts ==============================
platform linux -- Python 3.12.8, pytest-8.3.5, pluggy-1.5.0
django settings: myapp.settings.test
collected 45 items

tests/test_error_handling.py::test_failure_recovery ... ok
tests/test_error_handling.py::test_error_format_validation ... ok
tests/test_error_handling.py::test_error_serialization ... ok
tests/test_error_logging.py::test_log_error_message ... ok
tests/test_error_logging.py::test_log_error_stacktrace ... ok
tests/test_error_logging.py::test_error_rate_limiting ... ok
tests/test_exception_handler.py::test_handle_type_error ... ok
tests/test_exception_handler.py::test_handle_value_error ... ok
tests/test_exception_handler.py::test_handle_attribute_error ... ok
tests/test_exception_handler.py::test_exception_chain ... ok
tests/test_failure_modes.py::test_graceful_failure ... ok
tests/test_failure_modes.py::test_failure_notification ... ok
tests/test_failure_modes.py::test_failure_retry ... ok
tests/test_failure_modes.py::test_failure_circuit_breaker ... ok
tests/views/test_error_views.py::test_error_page_404 ... ok
tests/views/test_error_views.py::test_error_page_500 ... ok
tests/views/test_error_views.py::test_error_json_response ... ok
tests/middleware/test_exception_middleware.py::test_exception_logging ... ok
tests/middleware/test_exception_middleware.py::test_exception_response ... ok
tests/middleware/test_exception_middleware.py::test_exception_notification ... ok
tests/api/test_error_responses.py::test_error_400 ... ok
tests/api/test_error_responses.py::test_error_401 ... ok
tests/api/test_error_responses.py::test_error_403 ... ok
tests/api/test_error_responses.py::test_error_422 ... ok
tests/api/test_error_responses.py::test_error_429 ... ok
tests/api/test_error_responses.py::test_error_503 ... ok
tests/core/test_pipeline.py::test_ingest ... FAILED

================================= FAILURES ====================================
_______________________________ test_ingest ___________________________________

tests/core/test_pipeline.py:42: in test_ingest
    result = pipeline.process(doc)
backend/core/pipeline.py:87: in process
    chunks = self.chunker.split(text)
E   TypeError: 'NoneType' object is not callable

=========================== short test summary info ============================
FAILED tests/core/test_pipeline.py::test_ingest - TypeError: 'NoneType' object is not callable
========================= 1 failed, 44 passed =================================`;

// =============================================================================
// Test 2: Java/Spring JUnit-style test output
// =============================================================================
const JAVA_JUNIT_FIXTURE = `> Task :compileJava
> Task :processResources NO-SOURCE
> Task :classes
> Task :compileTestJava
> Task :processTestResources NO-SOURCE
> Task :testClasses
> Task :test

ErrorHandlerTest > testRetryOnTransientFailure() PASSED
ErrorHandlerTest > testLogErrorDetails() PASSED
ErrorHandlerTest > testErrorCodeMapping() PASSED
FailoverServiceTest > testGracefulDegradation() PASSED
FailoverServiceTest > testFailoverToSecondary() PASSED
FailoverServiceTest > testFailbackTorimary() PASSED
ExceptionMapperTest > testMapToHttpStatus() PASSED
ExceptionMapperTest > testMapToErrorResponse() PASSED
ExceptionMapperTest > testMapNullPointerException() PASSED
FailureDetectorTest > testHeartbeatTimeout() PASSED
FailureDetectorTest > testFailureThreshold() PASSED
FailureDetectorTest > testErrorRateCalculation() PASSED
ErrorReportingTest > testSendErrorToSentry() PASSED
ErrorReportingTest > testErrorAggregation() PASSED
ErrorMetricsTest > testErrorCountIncrement() PASSED
ErrorMetricsTest > testFailureRateComputation() PASSED
DatabaseConnectionTest > testPoolExhaustion() FAILED

com.example.DatabaseConnectionTest > testPoolExhaustion FAILED
    org.opentest4j.AssertionFailedError: Connection pool exhausted
        at com.example.DatabaseConnectionTest.testPoolExhaustion(DatabaseConnectionTest.java:42)

Tests run: 17, Failures: 1, Errors: 0, Skipped: 0

BUILD FAILED in 12s`;

// =============================================================================
// Test 3: Rust/Cargo test output
// =============================================================================
const RUST_CARGO_FIXTURE = `   Compiling myapp v0.1.0 (/home/runner/work/myapp)
    Finished test [unoptimized + debuginfo] target(s) in 3.42s
     Running unittests src/lib.rs (target/debug/deps/myapp-abc123)

running 15 tests
test error_recovery::test_retry_logic ... ok
test error_recovery::test_backoff_strategy ... ok
test error_recovery::test_max_retries ... ok
test failure_detector::test_timeout_handling ... ok
test failure_detector::test_heartbeat_check ... ok
test failure_detector::test_failure_threshold ... ok
test panic_handler::test_unwind_safety ... ok
test panic_handler::test_catch_unwind ... ok
test panic_handler::test_panic_hook ... ok
test error_types::test_error_display ... ok
test error_types::test_error_source_chain ... ok
test error_types::test_error_downcast ... ok
test error_types::test_from_conversion ... ok
test network::test_connection_timeout ... ok
test network::test_connection_refused ... FAILED

failures:

---- network::test_connection_refused stdout ----
thread 'network::test_connection_refused' panicked at 'assertion failed: \`(left == right)\`
  left: \`ConnectionError("refused")\`,
 right: \`ConnectionError("timeout")\`', src/network.rs:142:9

failures:
    network::test_connection_refused

test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.52s`;

// =============================================================================
// Test 4: Go test output
// =============================================================================
const GO_TEST_FIXTURE = `=== RUN   TestErrorHandling
--- PASS: TestErrorHandling (0.01s)
=== RUN   TestErrorWrapping
--- PASS: TestErrorWrapping (0.00s)
=== RUN   TestFailoverLogic
--- PASS: TestFailoverLogic (0.02s)
=== RUN   TestErrorChain
--- PASS: TestErrorChain (0.00s)
=== RUN   TestFailureRecovery
--- PASS: TestFailureRecovery (0.01s)
=== RUN   TestErrorResponse
--- PASS: TestErrorResponse (0.00s)
=== RUN   TestExceptionHandler
--- PASS: TestExceptionHandler (0.01s)
=== RUN   TestPanicRecovery
--- PASS: TestPanicRecovery (0.00s)
=== RUN   TestDatabaseMigration
--- FAIL: TestDatabaseMigration (0.05s)
    migration_test.go:42: expected migration to succeed but got: pq: relation "users" already exists
FAIL
exit status 1
FAIL	github.com/example/myapp/db	0.125s`;

// =============================================================================
// Test 5: pytest summary with mixed pass/fail (percentage style)
// =============================================================================
const PYTEST_PERCENT_FIXTURE = `============================= test session starts ==============================
platform linux -- Python 3.12.8, pytest-8.3.5, pluggy-1.5.0
collected 10 items

tests/test_error_utils.py PASSED                                         [ 10%]
tests/test_failure_modes.py PASSED                                       [ 20%]
tests/test_exception_types.py PASSED                                     [ 30%]
tests/test_error_recovery.py PASSED                                      [ 40%]
tests/test_error_formatting.py PASSED                                    [ 50%]
tests/test_failure_detection.py PASSED                                   [ 60%]
tests/test_error_aggregation.py PASSED                                   [ 70%]
tests/test_exception_handling.py PASSED                                  [ 80%]
tests/test_error_middleware.py PASSED                                    [ 90%]
tests/test_real_logic.py FAILED                                          [100%]

================================= FAILURES ====================================
_______________________________ test_real_logic _______________________________

tests/test_real_logic.py:15: in test_compute
    assert compute(5) == 25
E   AssertionError: assert 20 == 25

=========================== short test summary info ============================
FAILED tests/test_real_logic.py::test_compute - AssertionError: assert 20 == 25
= 9 passed, 1 failed =`;

// =============================================================================
// Tests
// =============================================================================

describe("log-parser noise reduction", () => {
  describe("Django/Python test output", () => {
    it("extracts only the real failure, not passing tests with error-like names", () => {
      const errors = parseErrors(DJANGO_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
      expect(errors.some((e) => e.message.includes("TypeError"))).toBe(true);
      // Should NOT contain passing test names
      expect(errors.some((e) => e.message.includes("test_failure_recovery"))).toBe(false);
      expect(errors.some((e) => e.message.includes("test_log_error_message"))).toBe(false);
      expect(errors.some((e) => e.message.includes("test_handle_type_error"))).toBe(false);
      expect(errors.some((e) => e.message.includes("test_error_page_404"))).toBe(false);
    });

    it("finds the real TypeError failure", () => {
      const errors = parseErrors(DJANGO_FIXTURE);
      const typeError = errors.find((e) => e.message.includes("TypeError"));
      expect(typeError).toBeDefined();
      expect(typeError!.message).toContain("'NoneType' object is not callable");
    });
  });

  describe("Java/Spring JUnit test output", () => {
    it("extracts only real failures, not passing tests with Error/Fail in class names", () => {
      const errors = parseErrors(JAVA_JUNIT_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
      // Should find the real failure
      expect(errors.some((e) =>
        e.message.includes("FAILED") || e.message.includes("AssertionFailedError")
      )).toBe(true);
      // Should NOT flag passing tests
      expect(errors.some((e) => e.message.includes("testRetryOnTransientFailure"))).toBe(false);
      expect(errors.some((e) => e.message.includes("testGracefulDegradation"))).toBe(false);
      expect(errors.some((e) => e.message.includes("testMapToHttpStatus"))).toBe(false);
      expect(errors.some((e) => e.message.includes("testSendErrorToSentry"))).toBe(false);
    });
  });

  describe("Rust/Cargo test output", () => {
    it("extracts only the real failure, not passing tests with error-like names", () => {
      const errors = parseErrors(RUST_CARGO_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
      // Should find the real failure
      expect(errors.some((e) =>
        e.message.includes("panicked") || e.message.includes("FAILED")
      )).toBe(true);
      // Should NOT flag passing tests with error/failure/panic in names
      expect(errors.some((e) => e.message.includes("test_retry_logic"))).toBe(false);
      expect(errors.some((e) => e.message.includes("test_unwind_safety"))).toBe(false);
      expect(errors.some((e) => e.message.includes("test_error_display"))).toBe(false);
      expect(errors.some((e) => e.message.includes("test_timeout_handling"))).toBe(false);
    });
  });

  describe("Go test output", () => {
    it("extracts only the real failure, not passing tests with Error/Fail in names", () => {
      const errors = parseErrors(GO_TEST_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
      // Should find the real failure
      expect(errors.some((e) =>
        e.message.includes("FAIL") || e.message.includes("TestDatabaseMigration")
      )).toBe(true);
      // Should NOT flag passing tests
      expect(errors.some((e) => e.message.includes("TestErrorHandling") && e.message.includes("PASS"))).toBe(false);
      expect(errors.some((e) => e.message.includes("TestFailoverLogic") && e.message.includes("PASS"))).toBe(false);
      expect(errors.some((e) => e.message.includes("TestErrorChain") && e.message.includes("PASS"))).toBe(false);
    });
  });

  describe("pytest percentage-style output", () => {
    it("extracts only the real failure, not passing tests with error-like names", () => {
      const errors = parseErrors(PYTEST_PERCENT_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
      // Should find the real failure
      expect(errors.some((e) =>
        e.message.includes("FAILED") || e.message.includes("AssertionError")
      )).toBe(true);
      // Should NOT flag passing tests
      expect(errors.some((e) => e.message.includes("test_error_utils") && e.message.includes("PASSED"))).toBe(false);
      expect(errors.some((e) => e.message.includes("test_failure_modes") && e.message.includes("PASSED"))).toBe(false);
      expect(errors.some((e) => e.message.includes("test_exception_types") && e.message.includes("PASSED"))).toBe(false);
    });

    it("finds the real AssertionError", () => {
      const errors = parseErrors(PYTEST_PERCENT_FIXTURE);
      expect(errors.some((e) => e.message.includes("AssertionError"))).toBe(true);
    });
  });

  describe("aggregate noise metrics", () => {
    it("Django fixture produces <= 5 errors total from 26 passing tests", () => {
      const errors = parseErrors(DJANGO_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
    });

    it("Java fixture produces <= 5 errors total from 16 passing tests", () => {
      const errors = parseErrors(JAVA_JUNIT_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
    });

    it("Rust fixture produces <= 5 errors total from 14 passing tests", () => {
      const errors = parseErrors(RUST_CARGO_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
    });

    it("Go fixture produces <= 5 errors total from 8 passing tests", () => {
      const errors = parseErrors(GO_TEST_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
    });

    it("pytest percentage fixture produces <= 5 errors total from 9 passing tests", () => {
      const errors = parseErrors(PYTEST_PERCENT_FIXTURE);
      expect(errors.length).toBeLessThanOrEqual(5);
    });
  });
});
