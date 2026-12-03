import { describe, it, expect } from "bun:test";
import { parseErrors, extractErrorContext } from "../../src/utils/log-parser";

const SAMPLE_LOG = `2026-03-19T14:02:10Z Run cd backend && uv run pytest tests/api tests/security tests/core tests/rag -v --tb=short
2026-03-19T14:02:11Z ============================= test session starts ==============================
2026-03-19T14:02:11Z platform linux -- Python 3.12.8, pytest-8.3.5, pluggy-1.5.0
2026-03-19T14:02:11Z collected 45 items
2026-03-19T14:02:12Z
2026-03-19T14:02:12Z tests/api/test_chat.py::test_health_check PASSED
2026-03-19T14:02:12Z tests/api/test_chat.py::test_chat_endpoint PASSED
2026-03-19T14:02:13Z tests/core/test_pipeline.py::test_ingest FAILED
2026-03-19T14:02:13Z
2026-03-19T14:02:13Z ================================= FAILURES ====================================
2026-03-19T14:02:13Z _______________________________ test_ingest ___________________________________
2026-03-19T14:02:13Z
2026-03-19T14:02:13Z tests/core/test_pipeline.py:42: in test_ingest
2026-03-19T14:02:13Z     result = pipeline.process(doc)
2026-03-19T14:02:13Z backend/core/pipeline.py:87: in process
2026-03-19T14:02:13Z     chunks = self.chunker.split(text)
2026-03-19T14:02:13Z E   TypeError: 'NoneType' object is not callable
2026-03-19T14:02:13Z
2026-03-19T14:02:13Z =========================== short test summary info ============================
2026-03-19T14:02:13Z FAILED tests/core/test_pipeline.py::test_ingest - TypeError: 'NoneType' object is not callable
2026-03-19T14:02:13Z ========================= 1 failed, 44 passed =================================
2026-03-19T14:02:14Z Error: Process completed with exit code 1.`;

const MULTILINE_ERROR_LOG = `Step 4/8 : RUN npm ci
npm ERR! code ERESOLVE
npm ERR! ERESOLVE unable to resolve dependency tree
npm ERR!
npm ERR! While resolving: frontend@0.1.0
npm ERR! Found: react@18.2.0
npm ERR! node_modules/react
npm ERR!   react@"^18.2.0" from the root project
npm ERR!
npm ERR! Could not resolve dependency:
npm ERR! peer react@"^17.0.0" from some-old-lib@1.0.0
npm ERR! node_modules/some-old-lib
npm ERR!
npm ERR! Fix the upstream dependency conflict
Error: Process completed with exit code 1.`;

const GITHUB_ACTIONS_EXIT_LOG = `FAIL src/test.ts
##[error]Process completed with exit code 1.`;

const TIMESTAMPED_GITHUB_ACTIONS_EXIT_LOG = `2026-03-19T14:02:13.000Z FAIL src/test.ts
2026-03-19T14:02:14.000Z ##[error]Process completed with exit code 1.`;

const JVM_STACK_TRACE_LOG = `ERROR: failed to compile app/main.kt:42
at app/main.kt:42
at app/service/UserService.kt:18`;

const PYTEST_TERMINAL_ERROR_LOG = `tests/core/test_pipeline.py::test_ingest ... ERROR
=================================== ERRORS ====================================
_______________________________ test_ingest ___________________________________
main.py:42: in test_ingest
    result = pipeline.process(doc)
backend/core/pipeline.py:87: in process
    chunks = self.chunker.split(text)
E   TypeError: 'NoneType' object is not callable`;

const ANSI_PYTEST_FAILURE_LOG = `2026-03-19T14:02:13.000+01:00 tests/core/test_pipeline.py::test_ingest \x1B[31mFAILED\x1B[0m
2026-03-19T14:02:13.000+01:00 \x1B[31m================================= FAILURES ====================================\x1B[0m
2026-03-19T14:02:13.000+01:00 _______________________________ test_ingest ___________________________________
2026-03-19T14:02:13.000+01:00 main.py:42: in test_ingest
2026-03-19T14:02:13.000+01:00     result = pipeline.process(doc)
2026-03-19T14:02:13.000+01:00 E   TypeError: 'NoneType' object is not callable`;

// --- Benchmark false-positive fixtures ---

const PYTEST_PASSING_WITH_ERROR_NAMES = `============================= test session starts ==============================
platform linux -- Python 3.12.8, pytest-8.3.5, pluggy-1.5.0
collected 12 items

tests/test_error_handling.py::test_error_recovery PASSED
tests/test_error_handling.py::test_error_logging PASSED
tests/test_error_handling.py::test_error_format PASSED
tests/test_failure_modes.py::test_failure_recovery PASSED
tests/test_failure_modes.py::test_failure_notification PASSED
tests/test_exceptions.py::test_exception_chaining PASSED

============================== 6 passed =======================================`;

const PYTEST_MIXED_PASS_FAIL_WITH_ERROR_NAMES = `============================= test session starts ==============================
collected 8 items

tests/test_error_handling.py::test_error_recovery PASSED
tests/test_error_handling.py::test_error_logging PASSED
tests/test_error_handling.py::test_error_format FAILED

================================= FAILURES ====================================
_______________________________ test_error_format _____________________________

tests/test_error_handling.py:42: in test_error_format
    result = format_error(err)
E   AssertionError: expected 'Error: x' got 'Error: y'

=========================== short test summary info ============================
FAILED tests/test_error_handling.py::test_error_format - AssertionError: expected 'Error: x' got 'Error: y'
========================= 1 failed, 2 passed ==================================`;

const CARGO_TEST_OUTPUT = `running 8 tests
test error_handling::test_error_display ... ok
test error_handling::test_error_source ... ok
test error_handling::test_error_conversion ... ok
test failure_recovery::test_retry_on_failure ... ok
test failure_recovery::test_failure_callback ... ok
test parser::test_parse_valid ... ok
test parser::test_parse_invalid ... FAILED

failures:

---- parser::test_parse_invalid stdout ----
thread 'parser::test_parse_invalid' panicked at 'assertion failed: result.is_err()'

failures:
    parser::test_parse_invalid

test result: FAILED. 1 passed; 1 failed; 0 ignored`;

const GRADLE_BUILD_OUTPUT = `> Task :compileJava
> Task :processResources
> Task :classes
> Task :compileTestJava
> Task :testClasses
> Task :test

ErrorHandlerTest > testErrorHandling PASSED
ErrorHandlerTest > testErrorRecovery PASSED
FailureDetectorTest > testFailureDetection PASSED

BUILD SUCCESSFUL in 45s
7 actionable tasks: 7 executed`;

const GRADLE_FAILING_BUILD = `> Task :compileJava
> Task :test

ErrorHandlerTest > testErrorHandling PASSED
UserServiceTest > testCreateUser FAILED

BUILD FAILED in 12s
Exception: Could not resolve all dependencies`;

const PYTHON_IMPORT_LINES = `import error_utils
from error_handler import ErrorHandler
from failure_detector import FailureDetector
import traceback`;

const GITHUB_ACTIONS_GROUP_HEADERS = `##[group]Run actions/setup-python@v4
##[group]Error handling configuration
##[endgroup]
ERROR: actual build failure here`;

const ANSI_COLORED_OUTPUT = `\x1B[32mPASSED\x1B[0m tests/test_error_handling.py::test_error_recovery
\x1B[31mFAILED\x1B[0m tests/test_parser.py::test_parse
\x1B[31mERROR\x1B[0m: compilation failed at src/main.rs:42`;

const FILE_LISTING_WITH_ERROR_NAMES = `ErrorHandler.java:45
FailureDetector.java:12
error_utils.py:8
main.py:42`;

describe("Log Parser", () => {
  describe("parseErrors", () => {
    it("extracts error lines from pytest output", () => {
      const errors = parseErrors(SAMPLE_LOG);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.message.includes("TypeError"))).toBeTrue();
    });

    it("extracts file paths from stack traces", () => {
      const errors = parseErrors(SAMPLE_LOG);
      const typeError = errors.find((e) => e.message.includes("TypeError"));
      expect(typeError).toBeDefined();
      expect(typeError!.filePaths).toContain("backend/core/pipeline.py");
      expect(typeError!.filePaths).toContain(
        "tests/core/test_pipeline.py"
      );
    });

    it("extracts npm dependency resolution errors", () => {
      const errors = parseErrors(MULTILINE_ERROR_LOG);
      expect(errors.length).toBeGreaterThan(0);
      expect(
        errors.some((e) => e.message.includes("ERESOLVE"))
      ).toBeTrue();
    });

    it("returns empty array for clean logs", () => {
      const cleanLog = `2026-03-19T14:02:10Z All tests passed
2026-03-19T14:02:10Z ========================= 45 passed =================================`;
      const errors = parseErrors(cleanLog);
      expect(errors).toEqual([]);
    });

    it("does not treat GitHub Actions exit markers as separate errors", () => {
      const errors = parseErrors(GITHUB_ACTIONS_EXIT_LOG);
      expect(errors).toHaveLength(1);
      expect(errors[0]?.message).toBe("FAIL src/test.ts");
    });

    it("does not treat timestamped GitHub Actions exit markers as separate errors", () => {
      const errors = parseErrors(TIMESTAMPED_GITHUB_ACTIONS_EXIT_LOG);
      expect(errors).toHaveLength(1);
      expect(errors[0]?.message).toBe("FAIL src/test.ts");
    });

    it("extracts file paths for JVM stack traces", () => {
      const errors = parseErrors(JVM_STACK_TRACE_LOG);
      expect(errors).toHaveLength(1);
      expect(errors[0]?.filePaths).toContain("app/main.kt");
      expect(errors[0]?.filePaths).toContain("app/service/UserService.kt");
    });

    it("extracts pytest terminal ... ERROR lines with traceback context", () => {
      const errors = parseErrors(PYTEST_TERMINAL_ERROR_LOG);
      expect(errors.some((e) => e.message.includes("ERROR"))).toBeTrue();
      expect(errors.some((e) => e.filePaths.includes("main.py"))).toBeTrue();
      expect(errors.some((e) => e.filePaths.includes("backend/core/pipeline.py"))).toBeTrue();
    });

    it("does not collapse different errors sharing a long prefix (Bug #2)", () => {
      // Two different test failures from the same file — old 50-char dedup would drop the second
      const log = [
        "FAILED tests/core/test_pipeline.py::test_method_alpha - AssertionError: expected 1",
        "FAILED tests/core/test_pipeline.py::test_method_bravo - AssertionError: expected 2",
      ].join("\n");
      const errors = parseErrors(log);
      expect(errors.length).toBe(2);
      expect(errors.some((e) => e.message.includes("test_method_alpha"))).toBeTrue();
      expect(errors.some((e) => e.message.includes("test_method_bravo"))).toBeTrue();
    });

    it("keeps pytest terminal ... FAILED context after ANSI normalization", () => {
      const context = extractErrorContext(
        ANSI_PYTEST_FAILURE_LOG,
        "tests/core/test_pipeline.py::test_ingest FAILED",
        6
      );

      expect(context).toContain("TypeError: 'NoneType' object is not callable");
      expect(context).toContain("main.py:42");
    });
  });

  // --- False-positive filtering tests ----------------------------------------

  describe("false-positive filtering", () => {
    describe("pytest passing tests with 'error' in names", () => {
      it("skips PASSED tests containing 'error' in test/file names", () => {
        const errors = parseErrors(PYTEST_PASSING_WITH_ERROR_NAMES);
        expect(errors).toEqual([]);
      });

      it("still catches real failures alongside passing error-named tests", () => {
        const errors = parseErrors(PYTEST_MIXED_PASS_FAIL_WITH_ERROR_NAMES);
        expect(errors.length).toBeGreaterThan(0);
        // Should catch the actual FAILED test + AssertionError
        expect(errors.some((e) => e.message.includes("FAILED"))).toBeTrue();
        // Should NOT have entries for the PASSED tests
        expect(errors.some((e) => e.message.includes("PASSED"))).toBeFalse();
      });
    });

    describe("cargo test output with 'error' in test names", () => {
      it("skips passing cargo tests with 'error'/'failure' in names", () => {
        const errors = parseErrors(CARGO_TEST_OUTPUT);
        // Should catch the real failure (panicked / FAILED) but NOT the passing tests
        expect(errors.some((e) =>
          e.message.includes("panicked") || e.message.includes("FAILED")
        )).toBeTrue();
        // Should not have errors from "test error_handling::test_error_display ... ok"
        expect(errors.some((e) => e.message.includes("test_error_display"))).toBeFalse();
      });
    });

    describe("Gradle output with BUILD SUCCESSFUL", () => {
      it("skips passing Gradle tests and BUILD SUCCESSFUL lines", () => {
        const errors = parseErrors(GRADLE_BUILD_OUTPUT);
        expect(errors).toEqual([]);
      });

      it("catches real Gradle failures while skipping passing tests", () => {
        const errors = parseErrors(GRADLE_FAILING_BUILD);
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.some((e) =>
          e.message.includes("FAILED") || e.message.includes("Exception")
        )).toBeTrue();
        // Should not include the passing ErrorHandlerTest
        expect(errors.some((e) => e.message.includes("testErrorHandling"))).toBeFalse();
      });
    });

    describe("Python import statements", () => {
      it("skips import lines containing 'error' in module names", () => {
        const errors = parseErrors(PYTHON_IMPORT_LINES);
        expect(errors).toEqual([]);
      });
    });

    describe("GitHub Actions group headers", () => {
      it("skips ##[group] lines but catches real errors", () => {
        const errors = parseErrors(GITHUB_ACTIONS_GROUP_HEADERS);
        expect(errors.length).toBe(1);
        expect(errors[0]?.message).toContain("actual build failure");
      });
    });

    describe("ANSI escape sequences", () => {
      it("strips ANSI codes before pattern matching", () => {
        const errors = parseErrors(ANSI_COLORED_OUTPUT);
        // Should catch the real FAILED and ERROR lines
        expect(errors.some((e) => e.message.includes("FAILED"))).toBeTrue();
        expect(errors.some((e) => e.message.includes("compilation failed"))).toBeTrue();
        // Should NOT catch the PASSED line (has 'error' in the test name)
        expect(errors.some((e) => e.message.includes("PASSED"))).toBeFalse();
      });
    });

    describe("file listings with error-like class names", () => {
      it("skips bare file path lines like ErrorHandler.java:45", () => {
        const errors = parseErrors(FILE_LISTING_WITH_ERROR_NAMES);
        expect(errors).toEqual([]);
      });
    });
  });

  // --- Error capping tests ---------------------------------------------------

  describe("error capping", () => {
    it("caps errors at 20, keeping first 10 and last 10", () => {
      // Generate 30 unique error lines
      const lines = Array.from({ length: 30 }, (_, i) =>
        `ERROR: unique failure number ${i}`
      ).join("\n");
      const errors = parseErrors(lines);
      expect(errors).toHaveLength(20);
      // First error should be from the beginning
      expect(errors[0]?.message).toContain("number 0");
      // Last error should be from the end
      expect(errors[19]?.message).toContain("number 29");
    });

    it("returns all errors when under the cap", () => {
      const lines = Array.from({ length: 5 }, (_, i) =>
        `ERROR: failure ${i}`
      ).join("\n");
      const errors = parseErrors(lines);
      expect(errors).toHaveLength(5);
    });
  });

  // --- Real-world false positive regression tests ----------------------------

  describe("real-world false positive regressions", () => {
    it("does not flag 'test_failure_recovery ... ok' as an error", () => {
      const log = "test_failure_recovery ... ok";
      expect(parseErrors(log)).toEqual([]);
    });

    it("does not flag 'PASSED tests/test_error_handling.py' as an error", () => {
      const log = "PASSED tests/test_error_handling.py";
      expect(parseErrors(log)).toEqual([]);
    });

    it("does not flag 'import error_utils' as an error", () => {
      const log = "import error_utils";
      expect(parseErrors(log)).toEqual([]);
    });

    it("does not flag a standalone file path like 'ErrorHandler.java:45'", () => {
      const log = "ErrorHandler.java:45";
      expect(parseErrors(log)).toEqual([]);
    });

    it("does flag 'ERROR: connection refused' as a real error", () => {
      const errors = parseErrors("ERROR: connection refused");
      expect(errors).toHaveLength(1);
      expect(errors[0]?.message).toContain("connection refused");
    });

    it("does flag 'FAILED tests/test_foo.py::test_bar' as a real error", () => {
      const errors = parseErrors("FAILED tests/test_foo.py::test_bar - AssertionError");
      expect(errors).toHaveLength(1);
    });

    it("does flag 'panic: runtime error' as a real error", () => {
      const errors = parseErrors("panic: runtime error: index out of range");
      expect(errors).toHaveLength(1);
      // The broad ERROR pattern matches first since "error" appears — that's fine,
      // the important thing is that the line IS detected as an error
      expect(errors[0]?.message).toContain("error");
    });

    it("does not flag pytest summary '1 failed, 44 passed' as a passing-test false positive", () => {
      // This line contains both "failed" and "passed" — the FAIL pattern matches,
      // and it IS a real signal (the summary), so it should be kept
      const log = "FAILED tests/core/test_pipeline.py::test_ingest\n========================= 1 failed, 44 passed =================================";
      const errors = parseErrors(log);
      expect(errors.some((e) => e.message.includes("FAILED"))).toBeTrue();
    });
  });

  describe("extractErrorContext", () => {
    it("extracts lines around the error with context", () => {
      const context = extractErrorContext(SAMPLE_LOG, "TypeError", 5);
      expect(context).toContain("TypeError");
      expect(context.split("\n").length).toBeGreaterThan(1);
      expect(context.split("\n").length).toBeLessThanOrEqual(11); // 5 before + error + 5 after
    });

    it("handles error at start of log", () => {
      const log = `ERROR: something broke\nline 2\nline 3`;
      const context = extractErrorContext(log, "ERROR: something", 5);
      expect(context).toContain("ERROR: something broke");
    });

    it("handles error at end of log", () => {
      const log = `line 1\nline 2\nERROR: something broke`;
      const context = extractErrorContext(log, "ERROR: something", 5);
      expect(context).toContain("ERROR: something broke");
    });

    it("prefers the LAST occurrence of an error for richer context (Bug #5)", () => {
      // Simulates pytest output: first occurrence is a summary line,
      // last occurrence is the detailed traceback section
      const log = [
        "tests/core/test_pipeline.py::test_ingest FAILED",
        "...other output...",
        "================================= FAILURES ====================================",
        "_______________________________ test_ingest ___________________________________",
        "tests/core/test_pipeline.py:42: in test_ingest",
        "    result = pipeline.process(doc)",
        "backend/core/pipeline.py:87: in process",
        "    chunks = self.chunker.split(text)",
        "E   TypeError: cannot call NoneType",
        "FAILED tests/core/test_pipeline.py::test_ingest - TypeError: cannot call NoneType",
      ].join("\n");
      const context = extractErrorContext(log, "FAILED", 2);
      // Should contain the LAST "FAILED" line (detailed summary section), not the first
      expect(context).toContain("TypeError: cannot call NoneType");
    });
  });
});
