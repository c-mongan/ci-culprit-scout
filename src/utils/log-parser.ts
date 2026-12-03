export interface ParsedError {
  message: string;
  filePaths: string[];
  lineNumber?: number;
  context: string;
}

/**
 * Maximum errors to return. If more are found, keep the first MAX_ERRORS/2
 * and last MAX_ERRORS/2 — summary errors tend to appear at the top and
 * detailed tracebacks at the bottom.
 */
const MAX_ERRORS = 20;

// --- ANSI escape stripping ---------------------------------------------------
const ANSI_ESCAPE = /\x1B(?:\[[0-9;]*[A-Za-z]|\([B0-9])/g;

function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE, "");
}

function stripTimestamp(text: string): string {
  return text.replace(TIMESTAMP_PREFIX, "");
}

function normalizeForContextSearch(text: string): string {
  return stripTimestamp(stripAnsi(text)).trim().toLowerCase();
}

// --- Primary error patterns --------------------------------------------------
// These are checked first. Each pattern is applied to the ANSI-stripped,
// timestamp-stripped line.
const PRIMARY_ERROR_PATTERNS = [
  // --- Broad keyword patterns (catch most errors across all languages) ---
  /\bERROR\b:?\s*.*/i,
  /\bFAIL(ED)?\b:?\s*.*/i,
  /\bException\b:?\s*.+/i,
  /\bpanic(?:ked)?\b:?\s*.+/i,

  // --- Specific error class names (Python, JS, Rust, Go, Java, etc.) ---
  // These are needed because \bERROR\b doesn't match inside compound words
  // like AssertionError, RuntimeError, ConnectionError, etc.
  /\bTypeError\b:?\s*.+/,
  /\bReferenceError\b:?\s*.+/,
  /\bSyntaxError\b:?\s*.+/,
  /\bAttributeError\b:?\s*.+/,
  /\bImportError\b:?\s*.+/,
  /\bModuleNotFoundError\b:?\s*.+/,
  /\bValueError\b:?\s*.+/,
  /\bKeyError\b:?\s*.+/,

  // Generic *Error: pattern — catches any CamelCase error class followed by ":"
  // Covers: AssertionError, RuntimeError, OSError, ConnectionError, TimeoutError,
  // FileNotFoundError, PermissionError, IndexError, NotImplementedError, IOError,
  // OverflowError, ZeroDivisionError, and any future error classes.
  // The uppercase first letter + ":" requirement avoids matching identifiers
  // like "handleError" or "onError".
  /\b[A-Z]\w*Error\b:\s*.+/,

  // --- Database errors (ClickHouse, PostgreSQL) ---
  // ClickHouse: "Code: 47. DB::Exception: Unknown identifier: a"
  /DB::Exception:.+/,
  // PostgreSQL: "psycopg2.OperationalError:", "django.db.utils.OperationalError:"
  /\bOperationalError\b:\s*.+/,
  /\bIntegrityError\b:\s*.+/,
  /\bProgrammingError\b:\s*.+/,
  /\bDataError\b:\s*.+/,

  // --- Django/Python config errors (no "Error" suffix) ---
  // "ImproperlyConfigured: AUTH_USER_MODEL refers to..."
  /\bImproperlyConfigured\b:\s*.+/,
  // "CommandError: ..." (Django management commands)
  /\bCommandError\b:\s*.+/,
  // "SystemCheckError: ..." (Django system checks)
  /\bSystemCheckError\b:\s*.+/,

  // --- Package manager errors ---
  /npm ERR!.+/,
  /ERR_PNPM_\w+/,
  // Yarn: "error An unexpected error occurred"
  /^error\s+An unexpected error occurred/i,
  // pip: "Could not find a version that satisfies"
  /Could not find a version that satisfies/,
  /No matching distribution found/,

  // --- Pytest assertion detail lines (E prefix format) ---
  // "E       AssertionError: assert 4 == 5"
  /\bE\s+\w+Error:.+/,
  // Pytest short summary: "FAILED test.py::test_name - assert 4 == 5"
  // (already caught by broad FAIL pattern, but captures the assertion detail)

  // --- Compiler/linter diagnostic formats ---
  // Rust/ruff error codes: "error[E0308]: mismatched types" or "error[io]"
  /\berror\[\w+\].*$/i,
  // Go compile errors: "./main.go:10:5: undefined: foo" (no ERROR keyword)
  /^\s*\.?\/?[\w\-./]+\.go:\d+:\d+:\s*.+/,
  // Type checker summaries: "Found 900 errors in 260 files" (mypy, ty, tsc)
  /Found \d+ errors? in \d+ files?/i,
  // C/C++ compiler: "file.c:10:5: error:" or "undefined reference to 'foo'"
  /undefined reference to/,
  // Swift/Kotlin compiler errors follow the same file:line:col: error: format
  // (caught by Go pattern generalized below)

  // --- Test framework specific ---
  // Playwright/Vitest/Jest timeouts without ERROR prefix
  /[Tt]imeout of \d+m?s exceeded/,
  // Playwright assertion: "expect(received).toEqual(expected)" without Error: prefix
  /expect\(received\)\.\w+\(expected\)/,
  // Python traceback header (always precedes the actual exception)
  /Traceback \(most recent call last\)/,
  // Django test runner: "FAIL: test_name (app.tests.TestClass)"
  // (caught by broad FAIL pattern)
  // Go test failure detail: "    x_test.go:6: ..." (indented file:line: message)
  /^\s+\w+_test\.go:\d+:\s*.+/,
  // Cargo test summary: "test result: FAILED. N passed; N failed"
  /test result: FAILED/,
  // Jest/Vitest: "● test name" (bullet marker for failed test)
  /●\s+.+/,

  // --- CI/build system failures ---
  /BUILD FAILURE/,
  // Docker build: "ERROR: Service 'web' failed to build"
  // (caught by broad ERROR pattern)
  // GitHub Actions: "Error: Process completed with exit code N"
  // (caught by broad ERROR pattern)
  // Terraform: "Error: " (caught by broad ERROR pattern)

  // --- Crash and signal indicators ---
  /\bSegmentation fault\b/i,
  /\bSIGSEGV\b/,
  /\bSIGABRT\b/,
  /\bSIGKILL\b/,
  /\bkilled\b.*\bOOM\b/i,
  /\bOut of memory\b/i,

  // --- Infrastructure/resource errors ---
  /No space left on device/i,
  /command not found/,
  /Permission denied/,
  /Could not resolve host/i,
  /Connection refused/,
  /Connection reset by peer/,
  /certificate has expired/i,

  // --- Version constraint mismatches ---
  // Not "errors" per se, but the root cause the LLM needs
  /requires go\s*>=?\s*\d+/i,
  /engine "node" is incompatible/i,
  /requires-python.*not compatible/i,
  /edition \d{4}.*requires.*rustc/i,
];

const FALLBACK_ERROR_PATTERNS = [
  /Process completed with exit code [^0]\d*/,
];

const FILE_PATH_PATTERN =
  /(?:^|\s|["'(])([a-zA-Z0-9_\-./]+\.(?:ts|tsx|js|jsx|py|go|rs|java|kt|kts|rb|php|swift|scala|cs|c|cc|cpp|cxx|h|hpp|vue|svelte|css|scss|json|yaml|yml|toml|sh|sql))(?::(\d+))?/gm;

const TIMESTAMP_PREFIX =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?\s*/;

const NOISE_PATTERNS = [
  /^\s*$/,
  /^=+$/,
  /^-+$/,
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?Z?\s*$/,
];

// --- False-positive filters --------------------------------------------------
// Lines matching any of these are passing tests, success messages, or non-error
// context that happen to contain "error" / "fail" as substrings.

/** Signals that indicate the line is a PASSING test or success output */
const PASS_SIGNALS = [
  /\bPASSED\b/,
  /\bSUCCESSFUL\b/,
  /\bSUCCESS\b/,
  /\.\.\.\s*ok\s*$/,  // pytest/cargo "... ok" at end of line
  /\u2713/,        // checkmark
  /\bpassed\b/,    // "45 passed"
];

/**
 * Lines matching these patterns should be skipped entirely.
 * Order matters — checked top-to-bottom, first match wins.
 */
const FALSE_POSITIVE_PATTERNS: RegExp[] = [
  // Passing pytest test lines: "tests/test_error_handling.py::test_foo PASSED"
  /^\S+::\S+\s+PASSED/,
  // Passing pytest with percentage: "tests/test_error.py PASSED  [ 50%]" or "PASSED"
  /PASSED\s*(\[\s*\d+%\])?$/,
  // Passing test with " ok" (pytest/cargo): "test_failure_recovery ... ok"
  /\.\.\.\s*ok\s*$/,
  // Cargo test pass: "test error_handling ... ok"
  /^test\s+\S+\s+\.\.\.\s+ok\b/,
  // Gradle BUILD SUCCESSFUL
  /\bBUILD SUCCESSFUL\b/,
  // GitHub Actions group headers (workflow YAML metadata)
  /^##\[group\]/,
  // Python import statements: "import error_utils", "from error_handler import ..."
  /^\s*(import|from)\s+\S+/,
  // Just a file listing / path with no error message (e.g., "ErrorHandler.java:45")
  // Only the file path + optional line number, nothing else meaningful
  /^\s*\S+\.(java|py|ts|js|rs|go|kt|rb|cpp|c|h|cs)\s*:\s*\d+\s*$/,
  // Pytest summary line showing only passes: "= 45 passed ="  (no "failed" count)
  /^=+\s+\d+\s+passed\s+=+$/,
  // Cargo test result: "test result: ok."
  /^test result:\s*ok\b/,
  // Go test pass: "--- PASS: TestName (0.00s)"
  /^---\s*PASS:/,
  // Traceback line that's inside a passing test's captured output
  // (pytest captures stdout/stderr from passing tests too)
  /^-+ Captured std(?:out|err) (?:call|setup|teardown) -+$/,
  // Connection/permission lines that are test setup descriptions, not real errors
  // e.g., "Testing connection refused handling..."
  /[Tt]esting\s+.*(?:connection|permission|timeout)/,
  // Log level configuration: "level=error" in structured logging config
  /level\s*=\s*error/i,
  // Error handling test names: "test_handles_connection_refused"
  /^(?:def |async def |fn |func |it\(|test\(|describe\().*(?:error|fail|timeout|refused)/i,
];

/**
 * For the broad ERROR/FAIL patterns (first two in PRIMARY_ERROR_PATTERNS),
 * require them to look like actual error messages, not just identifiers
 * that happen to contain "error" or "fail".
 *
 * Returns true if the match looks like a false positive for the broad patterns.
 */
function isBroadPatternFalsePositive(
  matchedText: string,
  patternIndex: number
): boolean {
  // Only apply to the broad ERROR and FAIL patterns (indices 0 and 1)
  if (patternIndex > 1) return false;

  // If the keyword is immediately followed by alphanumeric (part of an identifier
  // like "ErrorHandler", "FailureRecovery"), it's not a real error — UNLESS
  // it's followed by ":" which is a real error pattern like "ERROR: something"
  // or "FAILED: something"
  const broadKeyword = patternIndex === 0
    ? /\bERROR\b/i
    : /\bFAIL(?:ED)?\b/i;

  const keyMatch = matchedText.match(broadKeyword);
  if (!keyMatch) return false;

  const afterKeyword = matchedText.slice(
    keyMatch.index! + keyMatch[0].length
  );

  // If directly followed by nothing meaningful (just whitespace then end),
  // it's ambiguous but we'll allow it (e.g., "FAILED" at end of line)
  if (/^\s*$/.test(afterKeyword)) return false;

  // If followed by ":" or whitespace + message text, it's a real error
  if (/^[:\s]/.test(afterKeyword)) return false;

  // Otherwise it's embedded in an identifier (e.g., "ErrorHandler", "FailureMode")
  return true;
}

function isNoiseLine(line: string): boolean {
  return NOISE_PATTERNS.some((p) => p.test(line.trim()));
}

/**
 * Context-aware false positive check. Examines the cleaned line to see
 * if it matches known non-error patterns (passing tests, imports, etc.).
 */
function isFalsePositive(cleanedLine: string): boolean {
  return FALSE_POSITIVE_PATTERNS.some((p) => p.test(cleanedLine));
}

/**
 * Check if a line with a passing test signal also contains a genuine error keyword
 * in a meaningful position. E.g., "FAILED tests/test_error_handling.py" — the word
 * "FAILED" at the start is the real signal, "error" in the path is not.
 *
 * Lines that contain BOTH a pass signal AND no other strong error context -> skip.
 */
function hasPassSignalWithoutError(cleanedLine: string): boolean {
  const hasPassSignal = PASS_SIGNALS.some((p) => p.test(cleanedLine));
  if (!hasPassSignal) return false;

  // If the line starts with a strong error keyword (ERROR:, FAIL, Exception),
  // don't skip it even if it also contains a pass signal somewhere
  if (/^\s*(?:ERROR\b|FAIL(?:ED)?\b|Exception\b|panic\b)/i.test(cleanedLine)) {
    return false;
  }

  return true;
}

function stripGitHubErrorPrefix(line: string): string {
  return line
    .replace(TIMESTAMP_PREFIX, "")
    .replace(/^##\[error\]/, "")
    .trim();
}

function extractFilePaths(text: string): string[] {
  const paths = new Set<string>();
  let match: RegExpExecArray | null;
  const re = new RegExp(FILE_PATH_PATTERN.source, FILE_PATH_PATTERN.flags);
  while ((match = re.exec(text)) !== null) {
    const path = match[1];
    if (path && !path.startsWith("http") && !path.startsWith("//")) {
      paths.add(path);
    }
  }
  return [...paths];
}

/**
 * Cap errors to MAX_ERRORS. If there are more, keep the first half and last
 * half — CI logs typically have summary at the top and detail at the bottom.
 */
function capErrors(errors: ParsedError[]): ParsedError[] {
  if (errors.length <= MAX_ERRORS) return errors;

  const half = Math.floor(MAX_ERRORS / 2);
  return [
    ...errors.slice(0, half),
    ...errors.slice(errors.length - half),
  ];
}

export function parseErrors(log: string): ParsedError[] {
  const lines = log.split("\n");
  const errors: ParsedError[] = [];
  const seen = new Set<string>();

  collectErrors(lines, PRIMARY_ERROR_PATTERNS, seen, errors);

  if (errors.length === 0) {
    collectErrors(lines, FALLBACK_ERROR_PATTERNS, seen, errors);
  }

  return capErrors(errors);
}

export function extractErrorContext(
  log: string,
  errorText: string,
  contextLines: number = 5
): string {
  const lines = log.split("\n");
  const normalizedErrorText = normalizeForContextSearch(errorText);
  // Prefer the LAST occurrence — in most CI output (e.g., pytest), the detailed
  // traceback appears later than the summary line, giving richer context to the LLM.
  const errorIndex = lines.findLastIndex((line) => {
    const normalizedLine = normalizeForContextSearch(line);
    return normalizedLine.includes(normalizedErrorText) || line.includes(errorText);
  });

  if (errorIndex === -1) return "";

  const start = Math.max(0, errorIndex - contextLines);
  const end = Math.min(lines.length, errorIndex + contextLines + 1);

  return lines.slice(start, end).join("\n");
}

function collectErrors(
  lines: string[],
  patterns: RegExp[],
  seen: Set<string>,
  errors: ParsedError[]
): void {
  for (const [index, rawLine] of lines.entries()) {
    if (isNoiseLine(rawLine)) continue;

    // Strip ANSI escapes before any pattern matching
    const ansiStripped = stripAnsi(rawLine);
    const line = stripGitHubErrorPrefix(ansiStripped);
    if (!line) continue;

    // Skip lines that are clearly passing tests or non-error context
    if (isFalsePositive(line)) continue;
    if (hasPassSignalWithoutError(line)) continue;

    for (const [patternIndex, pattern] of patterns.entries()) {
      const match = line.match(pattern);
      if (!match) continue;

      // For broad ERROR/FAIL patterns, check if the keyword is embedded
      // in an identifier rather than being a standalone error message
      if (isBroadPatternFalsePositive(match[0], patternIndex)) continue;

      const message = match[0].trim();
      const key = message;
      if (seen.has(key)) break;

      seen.add(key);
      const contextStart = Math.max(0, index - 10);
      const contextEnd = Math.min(lines.length, index + 11);
      const contextBlock = lines.slice(contextStart, contextEnd).join("\n");

      errors.push({
        message,
        filePaths: extractFilePaths(contextBlock),
        context: contextBlock,
      });
      break;
    }
  }
}
