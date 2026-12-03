/**
 * Retry signal extractor — detects when a CI run is a retry and whether the
 * retry result proves the failure was intermittent or persistent.
 *
 * Pure function: no API calls, fully testable.
 * The script (check-retry.ts) handles GitHub API calls and feeds data here.
 */

export interface RetrySignal {
  currentRunId: number;
  currentAttempt: number;
  currentConclusion: string;
  previousAttempts: {
    attempt: number;
    conclusion: string;
    runId: number;
  }[];
  isRetry: boolean;
  previousAttemptFailed: boolean;
  retriedAndPassed: boolean;
  retriedAndFailed: boolean;
  signal:
    | "PROVEN_INTERMITTENT"
    | "PERSISTENT_FAILURE"
    | "FIRST_ATTEMPT"
    | "INSUFFICIENT_DATA";
}

/**
 * Analyze retry signals from a CI run.
 *
 * Logic:
 * - attempt=1 with no previous → FIRST_ATTEMPT
 * - attempt>1 but no previous data → INSUFFICIENT_DATA (can't determine)
 * - attempt>1, previous failed, current passed → PROVEN_INTERMITTENT
 * - attempt>1, previous failed, current failed → PERSISTENT_FAILURE
 * - attempt>1, previous passed (shouldn't happen) → INSUFFICIENT_DATA
 */
export function analyzeRetrySignal(
  runId: number,
  currentAttempt: number,
  currentConclusion: string,
  previousAttempts: { attempt: number; conclusion: string; runId: number }[]
): RetrySignal {
  const isRetry = currentAttempt > 1;

  // First attempt — nothing to compare
  if (!isRetry) {
    return {
      currentRunId: runId,
      currentAttempt,
      currentConclusion,
      previousAttempts,
      isRetry: false,
      previousAttemptFailed: false,
      retriedAndPassed: false,
      retriedAndFailed: false,
      signal: "FIRST_ATTEMPT",
    };
  }

  // Retry but no previous attempt data available
  if (previousAttempts.length === 0) {
    return {
      currentRunId: runId,
      currentAttempt,
      currentConclusion,
      previousAttempts,
      isRetry: true,
      previousAttemptFailed: false,
      retriedAndPassed: false,
      retriedAndFailed: false,
      signal: "INSUFFICIENT_DATA",
    };
  }

  // Find the immediately preceding attempt (highest attempt number < current)
  const sorted = [...previousAttempts].sort((a, b) => b.attempt - a.attempt);
  const immediatelyPrevious = sorted[0]!;
  const previousFailed = immediatelyPrevious.conclusion === "failure";

  // Previous attempt passed — unusual edge case, can't draw conclusions
  if (!previousFailed) {
    return {
      currentRunId: runId,
      currentAttempt,
      currentConclusion,
      previousAttempts,
      isRetry: true,
      previousAttemptFailed: false,
      retriedAndPassed: false,
      retriedAndFailed: false,
      signal: "INSUFFICIENT_DATA",
    };
  }

  // Previous failed — determine if retry fixed it
  const currentPassed =
    currentConclusion === "success" || currentConclusion === "completed";

  if (currentPassed) {
    return {
      currentRunId: runId,
      currentAttempt,
      currentConclusion,
      previousAttempts,
      isRetry: true,
      previousAttemptFailed: true,
      retriedAndPassed: true,
      retriedAndFailed: false,
      signal: "PROVEN_INTERMITTENT",
    };
  }

  // Both failed — persistent failure
  return {
    currentRunId: runId,
    currentAttempt,
    currentConclusion,
    previousAttempts,
    isRetry: true,
    previousAttemptFailed: true,
    retriedAndPassed: false,
    retriedAndFailed: true,
    signal: "PERSISTENT_FAILURE",
  };
}
