import { describe, expect, it } from "bun:test";
import {
  analyzeJobHistory,
  type CIJobHistoryEntry,
} from "../../src/posthog/job-history";

describe("analyzeJobHistory", () => {
  it("computes failure rate, streaks, and mixed history from recent runs", () => {
    const entries: CIJobHistoryEntry[] = [
      { conclusion: "failure", timestamp: "2026-03-22T12:00:00Z", sha: "a1" },
      { conclusion: "success", timestamp: "2026-03-22T11:00:00Z", sha: "b2" },
      { conclusion: "failure", timestamp: "2026-03-22T10:00:00Z", sha: "c3" },
      { conclusion: "success", timestamp: "2026-03-22T09:00:00Z", sha: "d4" },
      { conclusion: "failure", timestamp: "2026-03-22T08:00:00Z", sha: "e5" },
    ];

    const signal = analyzeJobHistory(entries);

    expect(signal.sampleSize).toBe(5);
    expect(signal.successes).toBe(2);
    expect(signal.failures).toBe(3);
    expect(signal.failureRatePct).toBe(60);
    expect(signal.mixedHistory).toBe(true);
    expect(signal.distinctShas).toBe(5);
    expect(signal.currentStreak).toEqual({ type: "failure", length: 1 });
    expect(signal.likelyIntermittent).toBe(true);
  });

  it("handles empty history without throwing", () => {
    const signal = analyzeJobHistory([]);

    expect(signal.sampleSize).toBe(0);
    expect(signal.failureRatePct).toBe(0);
    expect(signal.mixedHistory).toBe(false);
    expect(signal.currentStreak).toEqual({ type: "none", length: 0 });
    expect(signal.likelyIntermittent).toBe(false);
  });

  it("does not mark a long failure streak as intermittent", () => {
    const entries: CIJobHistoryEntry[] = [
      { conclusion: "failure", timestamp: "2026-03-22T12:00:00Z", sha: "a1" },
      { conclusion: "failure", timestamp: "2026-03-22T11:00:00Z", sha: "b2" },
      { conclusion: "failure", timestamp: "2026-03-22T10:00:00Z", sha: "c3" },
      { conclusion: "failure", timestamp: "2026-03-22T09:00:00Z", sha: "d4" },
    ];

    const signal = analyzeJobHistory(entries);

    expect(signal.mixedHistory).toBe(false);
    expect(signal.currentStreak).toEqual({ type: "failure", length: 4 });
    expect(signal.likelyIntermittent).toBe(false);
  });
});
