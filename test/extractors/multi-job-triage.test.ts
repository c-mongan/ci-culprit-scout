import { describe, it, expect } from "bun:test";
import {
  analyzeMultiJobRun,
  type MultiJobTriageInput,
  type MultiJobTriageResult,
} from "../../src/extractors/log-structure";

// Helper to build a minimal log that produces a specific error via parseErrors
function logWithError(errorMessage: string): string {
  return [
    "##[group]Run tests",
    `ERROR: ${errorMessage}`,
    "##[endgroup]",
    "##[error]Process completed with exit code 1",
  ].join("\n");
}

describe("analyzeMultiJobRun", () => {
  describe("1. Single job failure", () => {
    it("marks singleJobFailure when only 1 of 3 jobs fails", () => {
      const input: MultiJobTriageInput = {
        runId: 1001,
        jobs: [
          { jobId: 1, jobName: "lint", conclusion: "success" },
          {
            jobId: 2,
            jobName: "test",
            conclusion: "failure",
            log: logWithError("TypeError: Cannot read property 'foo' of undefined"),
          },
          { jobId: 3, jobName: "build", conclusion: "success" },
        ],
      };

      const result = analyzeMultiJobRun(input);

      expect(result.runId).toBe(1001);
      expect(result.totalJobs).toBe(3);
      expect(result.failedJobs).toBe(1);
      expect(result.passedJobs).toBe(2);
      expect(result.crossJobSignal.singleJobFailure).toBe(true);
      expect(result.crossJobSignal.allJobsSameError).toBe(false);
      expect(result.crossJobSignal.mixedErrors).toBe(false);

      // The single failed job should have errors extracted
      const failedJob = result.perJobResults.find((j) => j.jobId === 2)!;
      expect(failedJob.errors.length).toBeGreaterThan(0);
      expect(failedJob.errorSignatures.length).toBeGreaterThan(0);
    });
  });

  describe("2. Multiple jobs, same error", () => {
    it("detects allJobsSameError when all failing jobs share the same TypeError", () => {
      const sharedError = "TypeError: Cannot read property 'foo' of undefined";
      const input: MultiJobTriageInput = {
        runId: 2001,
        jobs: [
          {
            jobId: 1,
            jobName: "test-unit",
            conclusion: "failure",
            log: logWithError(sharedError),
          },
          {
            jobId: 2,
            jobName: "test-integration",
            conclusion: "failure",
            log: logWithError(sharedError),
          },
          {
            jobId: 3,
            jobName: "test-e2e",
            conclusion: "failure",
            log: logWithError(sharedError),
          },
        ],
      };

      const result = analyzeMultiJobRun(input);

      expect(result.failedJobs).toBe(3);
      expect(result.crossJobSignal.allJobsSameError).toBe(true);
      expect(result.crossJobSignal.mixedErrors).toBe(false);
      expect(result.crossJobSignal.singleJobFailure).toBe(false);
      expect(result.crossJobSignal.sharedErrorSignatures.length).toBeGreaterThan(0);
    });
  });

  describe("3. Multiple jobs, different errors", () => {
    it("detects mixedErrors when jobs fail with different error types", () => {
      const input: MultiJobTriageInput = {
        runId: 3001,
        jobs: [
          {
            jobId: 1,
            jobName: "test-unit",
            conclusion: "failure",
            log: logWithError("TypeError: Cannot read property 'foo' of undefined"),
          },
          {
            jobId: 2,
            jobName: "test-e2e",
            conclusion: "failure",
            log: logWithError("Error: Timeout waiting for element #submit-button after 30000ms"),
          },
          { jobId: 3, jobName: "lint", conclusion: "success" },
        ],
      };

      const result = analyzeMultiJobRun(input);

      expect(result.failedJobs).toBe(2);
      expect(result.crossJobSignal.mixedErrors).toBe(true);
      expect(result.crossJobSignal.allJobsSameError).toBe(false);
      expect(result.crossJobSignal.singleJobFailure).toBe(false);
      // Different errors → no shared signatures
      expect(result.crossJobSignal.sharedErrorSignatures.length).toBe(0);
    });
  });

  describe("4. Shared error signature across subset of jobs", () => {
    it("identifies shared error signatures when 2 of 3 failing jobs have the same error", () => {
      const sharedError = "TypeError: Cannot read property 'foo' of undefined";
      const input: MultiJobTriageInput = {
        runId: 4001,
        jobs: [
          {
            jobId: 1,
            jobName: "test-unit",
            conclusion: "failure",
            log: logWithError(sharedError),
          },
          {
            jobId: 2,
            jobName: "test-integration",
            conclusion: "failure",
            log: logWithError(sharedError),
          },
          {
            jobId: 3,
            jobName: "test-e2e",
            conclusion: "failure",
            log: logWithError("Error: Connection refused to database on port 5432"),
          },
        ],
      };

      const result = analyzeMultiJobRun(input);

      expect(result.failedJobs).toBe(3);
      expect(result.crossJobSignal.sharedErrorSignatures.length).toBeGreaterThan(0);
      // Not all same error, but there IS overlap → mixedErrors should be true
      expect(result.crossJobSignal.mixedErrors).toBe(true);
      expect(result.crossJobSignal.allJobsSameError).toBe(false);
    });
  });

  describe("5. Cancelled jobs are excluded from triage", () => {
    it("does not triage cancelled jobs, only failed ones", () => {
      const input: MultiJobTriageInput = {
        runId: 5001,
        jobs: [
          { jobId: 1, jobName: "test", conclusion: "success" },
          { jobId: 2, jobName: "build", conclusion: "success" },
          { jobId: 3, jobName: "deploy", conclusion: "cancelled" },
        ],
      };

      const result = analyzeMultiJobRun(input);

      expect(result.totalJobs).toBe(3);
      expect(result.failedJobs).toBe(0);
      expect(result.passedJobs).toBe(2);
      // No failures at all
      expect(result.perJobResults.every((j) => j.errors.length === 0 || j.conclusion === "cancelled")).toBe(true);
      expect(result.crossJobSignal.singleJobFailure).toBe(false);
      expect(result.crossJobSignal.allJobsSameError).toBe(false);
      expect(result.crossJobSignal.mixedErrors).toBe(false);
    });
  });

  describe("6. Real fixture test — single job log as multi-job input", () => {
    it("handles a real CI log in a multi-job context", async () => {
      // Use the markupsafe fixture as one of multiple jobs
      const realLog = await Bun.file("test/fixtures/logs/log-job-67751717878.txt").text();

      const input: MultiJobTriageInput = {
        runId: 6001,
        jobs: [
          { jobId: 1, jobName: "lint", conclusion: "success" },
          {
            jobId: 2,
            jobName: "test-python",
            conclusion: "failure",
            log: realLog,
          },
          { jobId: 3, jobName: "build", conclusion: "success" },
        ],
      };

      const result = analyzeMultiJobRun(input);

      expect(result.totalJobs).toBe(3);
      expect(result.failedJobs).toBe(1);
      expect(result.crossJobSignal.singleJobFailure).toBe(true);

      // The real fixture should produce real errors
      const failedJob = result.perJobResults.find((j) => j.jobId === 2)!;
      expect(failedJob.errors.length).toBeGreaterThan(0);
      expect(failedJob.errorSignatures.length).toBeGreaterThan(0);
      // Should contain markupsafe-related error
      const hasMarkupsafe = failedJob.errors.some((e) =>
        e.toLowerCase().includes("markupsafe") || e.toLowerCase().includes("wheel")
      );
      expect(hasMarkupsafe).toBe(true);
    });
  });

  describe("edge cases", () => {
    it("handles a job with no log gracefully", () => {
      const input: MultiJobTriageInput = {
        runId: 7001,
        jobs: [
          { jobId: 1, jobName: "test", conclusion: "failure" }, // no log
          { jobId: 2, jobName: "build", conclusion: "success" },
        ],
      };

      const result = analyzeMultiJobRun(input);

      expect(result.failedJobs).toBe(1);
      expect(result.crossJobSignal.singleJobFailure).toBe(true);
      const failedJob = result.perJobResults.find((j) => j.jobId === 1)!;
      expect(failedJob.errors).toEqual([]);
      expect(failedJob.errorSignatures).toEqual([]);
    });

    it("handles all jobs passing", () => {
      const input: MultiJobTriageInput = {
        runId: 8001,
        jobs: [
          { jobId: 1, jobName: "test", conclusion: "success" },
          { jobId: 2, jobName: "build", conclusion: "success" },
        ],
      };

      const result = analyzeMultiJobRun(input);

      expect(result.failedJobs).toBe(0);
      expect(result.passedJobs).toBe(2);
      expect(result.crossJobSignal.singleJobFailure).toBe(false);
      expect(result.crossJobSignal.allJobsSameError).toBe(false);
      expect(result.crossJobSignal.mixedErrors).toBe(false);
      expect(result.crossJobSignal.sharedErrorSignatures).toEqual([]);
    });
  });
});
