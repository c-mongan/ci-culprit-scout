import { describe, it, expect } from "bun:test";
import { analyzeRetrySignal, type RetrySignal } from "../../src/extractors/retry-signals";

describe("analyzeRetrySignal", () => {
  it("returns FIRST_ATTEMPT when attempt=1 with no previous attempts", () => {
    const result = analyzeRetrySignal(100, 1, "failure", []);
    expect(result.signal).toBe("FIRST_ATTEMPT");
    expect(result.isRetry).toBe(false);
    expect(result.previousAttemptFailed).toBe(false);
    expect(result.retriedAndPassed).toBe(false);
    expect(result.retriedAndFailed).toBe(false);
    expect(result.currentRunId).toBe(100);
    expect(result.currentAttempt).toBe(1);
    expect(result.currentConclusion).toBe("failure");
    expect(result.previousAttempts).toEqual([]);
  });

  it("returns PROVEN_INTERMITTENT when retry passed after failure", () => {
    const result = analyzeRetrySignal(100, 2, "success", [
      { attempt: 1, conclusion: "failure", runId: 100 },
    ]);
    expect(result.signal).toBe("PROVEN_INTERMITTENT");
    expect(result.isRetry).toBe(true);
    expect(result.previousAttemptFailed).toBe(true);
    expect(result.retriedAndPassed).toBe(true);
    expect(result.retriedAndFailed).toBe(false);
  });

  it("returns PERSISTENT_FAILURE when retry also failed", () => {
    const result = analyzeRetrySignal(100, 2, "failure", [
      { attempt: 1, conclusion: "failure", runId: 100 },
    ]);
    expect(result.signal).toBe("PERSISTENT_FAILURE");
    expect(result.isRetry).toBe(true);
    expect(result.previousAttemptFailed).toBe(true);
    expect(result.retriedAndPassed).toBe(false);
    expect(result.retriedAndFailed).toBe(true);
  });

  it("returns PROVEN_INTERMITTENT when multiple retries, last passes", () => {
    const result = analyzeRetrySignal(100, 3, "success", [
      { attempt: 1, conclusion: "failure", runId: 100 },
      { attempt: 2, conclusion: "failure", runId: 100 },
    ]);
    expect(result.signal).toBe("PROVEN_INTERMITTENT");
    expect(result.isRetry).toBe(true);
    expect(result.previousAttemptFailed).toBe(true);
    expect(result.retriedAndPassed).toBe(true);
    expect(result.retriedAndFailed).toBe(false);
    expect(result.currentAttempt).toBe(3);
    expect(result.previousAttempts.length).toBe(2);
  });

  it("returns PERSISTENT_FAILURE when multiple retries all fail", () => {
    const result = analyzeRetrySignal(100, 3, "failure", [
      { attempt: 1, conclusion: "failure", runId: 100 },
      { attempt: 2, conclusion: "failure", runId: 100 },
    ]);
    expect(result.signal).toBe("PERSISTENT_FAILURE");
    expect(result.isRetry).toBe(true);
    expect(result.previousAttemptFailed).toBe(true);
    expect(result.retriedAndPassed).toBe(false);
    expect(result.retriedAndFailed).toBe(true);
  });

  it("returns INSUFFICIENT_DATA when previous attempt passed (weird edge case)", () => {
    const result = analyzeRetrySignal(100, 2, "failure", [
      { attempt: 1, conclusion: "success", runId: 100 },
    ]);
    expect(result.signal).toBe("INSUFFICIENT_DATA");
    expect(result.isRetry).toBe(true);
    expect(result.previousAttemptFailed).toBe(false);
    expect(result.retriedAndPassed).toBe(false);
    expect(result.retriedAndFailed).toBe(false);
  });

  it("returns INSUFFICIENT_DATA when attempt=2 but empty previousAttempts", () => {
    const result = analyzeRetrySignal(100, 2, "success", []);
    expect(result.signal).toBe("INSUFFICIENT_DATA");
    expect(result.isRetry).toBe(true);
    expect(result.previousAttemptFailed).toBe(false);
    expect(result.retriedAndPassed).toBe(false);
    expect(result.retriedAndFailed).toBe(false);
  });
});
