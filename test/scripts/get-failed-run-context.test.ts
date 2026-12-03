import { describe, expect, it } from "bun:test";
import { getFailedRunContext } from "../../.claude/skills/ci-culprit-scout/scripts/get-failed-run-context";

describe("get-failed-run-context", () => {
  it("summarizes a single failed job for focused investigation", async () => {
    const result = await getFailedRunContext(
      {
        repo: "owner/repo",
        runId: 123,
      },
      {
        runDeepLogsFn: async () => ({
          repo: "owner/repo",
          runId: "123",
          failedJobs: 1,
          totalErrors: 1,
          infraPatternMatches: 0,
          unmatchedErrors: 1,
          note: "1 error needs reasoning",
          jobs: [
            {
              jobId: 1,
              jobName: "Backend Tests",
              started: "2026-03-22T10:00:00Z",
              completed: "2026-03-22T10:00:05Z",
              logSource: "github",
              summary: "1 step failed",
              logLines: 20,
              failedSteps: [{ name: "Run tests", exitCode: 1, output: "traceback" }],
              errors: [
                {
                  message: "TypeError: undefined is not a function",
                  signature: "sig-1",
                  filePaths: ["backend/core/pipeline.ts"],
                  context: "traceback",
                },
              ],
              infraSignals: {
                matches: [],
                unmatched: [{ error: "TypeError: undefined is not a function", signature: "sig-1" }],
                patternsChecked: 25,
              },
            },
          ],
        }),
      }
    );

    if ("error" in result) {
      throw new Error("expected failed run context");
    }

    expect(result.crossJobSummary.singleJobFailure).toBe(true);
    expect(result.crossJobSummary.recommendedHandling).toBe("focus_single_job");
    expect(result.jobs[0]?.errorSignatures).toEqual(["sig-1"]);
  });

  it("flags mixed failing jobs so the agent investigates them independently", async () => {
    const result = await getFailedRunContext(
      {
        repo: "owner/repo",
        runId: 456,
      },
      {
        runDeepLogsFn: async () => ({
          repo: "owner/repo",
          runId: "456",
          failedJobs: 2,
          totalErrors: 2,
          infraPatternMatches: 0,
          unmatchedErrors: 2,
          note: "2 errors need reasoning",
          jobs: [
            {
              jobId: 1,
              jobName: "Backend Tests",
              started: "2026-03-22T10:00:00Z",
              completed: "2026-03-22T10:00:05Z",
              logSource: "posthog",
              summary: "1 step failed",
              logLines: 20,
              failedSteps: [{ name: "Run tests", exitCode: 1, output: "traceback" }],
              errors: [
                {
                  message: "TypeError: undefined is not a function",
                  signature: "sig-1",
                  filePaths: ["backend/core/pipeline.ts"],
                  context: "traceback",
                },
              ],
              infraSignals: {
                matches: [],
                unmatched: [{ error: "TypeError: undefined is not a function", signature: "sig-1" }],
                patternsChecked: 25,
              },
            },
            {
              jobId: 2,
              jobName: "E2E Tests",
              started: "2026-03-22T10:00:00Z",
              completed: "2026-03-22T10:00:05Z",
              logSource: "github",
              summary: "1 step failed",
              logLines: 30,
              failedSteps: [{ name: "Run e2e", exitCode: 1, output: "timeout" }],
              errors: [
                {
                  message: "Error: Timeout waiting for element #submit-button after 30000ms",
                  signature: "sig-2",
                  filePaths: [],
                  context: "timeout",
                },
              ],
              infraSignals: {
                matches: [],
                unmatched: [{ error: "Error: Timeout waiting for element #submit-button after 30000ms", signature: "sig-2" }],
                patternsChecked: 25,
              },
            },
          ],
        }),
      }
    );

    if ("error" in result) {
      throw new Error("expected failed run context");
    }

    expect(result.crossJobSummary.singleJobFailure).toBe(false);
    expect(result.crossJobSummary.allJobsSameError).toBe(false);
    expect(result.crossJobSummary.mixedErrors).toBe(true);
    expect(result.crossJobSummary.recommendedHandling).toBe("investigate_jobs_independently");
  });
});
