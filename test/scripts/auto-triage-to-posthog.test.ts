import { describe, expect, it } from "bun:test";
import { autoTriageToPostHog } from "../../scripts/ci/auto-triage-to-posthog";

describe("auto-triage-to-posthog", () => {
  it("builds and captures baseline triage triage events", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    process.env.POSTHOG_PROJECT_TOKEN = "phc_test";

    const sentEvents: unknown[] = [];

    try {
      const result = await autoTriageToPostHog(
        {
          repo: "owner/repo",
          runId: 123,
        },
        {
          runDeepLogsFn: async () => ({
            runId: "123",
            repo: "owner/repo",
            failedJobs: 1,
            totalErrors: 1,
            infraPatternMatches: 0,
            unmatchedErrors: 1,
            note: "one unmatched",
            jobs: [{
              jobId: 1,
              jobName: "Backend Tests",
              started: "2026-03-22T10:00:00Z",
              completed: "2026-03-22T10:00:10Z",
              logSource: "posthog",
              summary: "1 step failed",
              logLines: 20,
              failedSteps: [{
                name: "Run tests",
                exitCode: 1,
                output: "ModuleNotFoundError: No module named 'hypothesis'",
              }],
              errors: [{
                message: "ModuleNotFoundError: No module named 'hypothesis'",
                signature: "sig-1",
                filePaths: ["tests/core/test_data_validation.py"],
                context: "traceback",
              }],
              infraSignals: {
                matches: [],
                unmatched: [{ error: "ModuleNotFoundError: No module named 'hypothesis'", signature: "sig-1" }],
                patternsChecked: 25,
              },
            }],
          }),
          collectIntermittentSignalsFn: async () => ({
            retry: {
              currentRunId: 123,
              currentAttempt: 1,
              currentConclusion: "failure",
              previousAttempts: [],
              isRetry: false,
              previousAttemptFailed: false,
              retriedAndPassed: false,
              retriedAndFailed: false,
              signal: "FIRST_ATTEMPT",
              headSha: "deadbeef",
              evidence: "first attempt",
            },
            errorHistory: {
              recurringErrors: [],
              newErrors: [{
                signature: "sig-1",
                normalizedError: "module not found",
                matchCount: 0,
                isRecurring: false,
              }],
              summary: {
                totalCurrentErrors: 1,
                recurringCount: 0,
                newCount: 1,
                runsChecked: 0,
                historySource: "none",
                verdict: "ALL NEW",
              },
            },
            jobHistory: null,
            summary: {
              intermittentEvidence: [],
              codeBreakEvidence: ["1 current error signature is new in recent history."],
              confidenceHint: "lean_code_break",
              recommendRetry: false,
              notes: [],
            },
          }),
          sendCapturePayloadFn: async (event) => {
            sentEvents.push(event);
            return { status: 200, url: "https://eu.i.posthog.com/capture/" };
          },
          fetchRunMetadata: async () => ({
            headSha: "deadbeef",
            branch: "refs/heads/main",
            workflowName: "Example CI",
          }),
        }
      );

      expect(result.jobsCaptured).toBe(1);
      expect(result.jobs[0]?.classification).toBe("environment");
      expect(result.jobs[0]?.confidence).toBe("high");
      expect(result.jobs[0]?.captureStatus).toBe(200);
      expect(result.jobs[0]?.event.triageVersion).toBe("baseline-v1");
      expect(result.jobs[0]?.event.suggestedAction).toContain("missing dependency");
      expect(sentEvents).toHaveLength(1);
    } finally {
      if (previousToken === undefined) {
        delete process.env.POSTHOG_PROJECT_TOKEN;
      } else {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });

  it("supports dry-run mode without a project token", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    delete process.env.POSTHOG_PROJECT_TOKEN;

    try {
      const result = await autoTriageToPostHog(
        {
          repo: "owner/repo",
          runId: 123,
          dryRun: true,
        },
        {
          runDeepLogsFn: async () => ({
            runId: "123",
            repo: "owner/repo",
            failedJobs: 1,
            totalErrors: 1,
            infraPatternMatches: 1,
            unmatchedErrors: 0,
            note: "infra match",
            jobs: [{
              jobId: 1,
              jobName: "Backend Tests",
              started: "2026-03-22T10:00:00Z",
              completed: "2026-03-22T10:00:05Z",
              logSource: "github",
              summary: "1 step failed",
              logLines: 10,
              failedSteps: [{ name: "Pull image", exitCode: 1, output: "toomanyrequests" }],
              errors: [{
                message: "toomanyrequests: docker rate limit exceeded",
                signature: "sig-1",
                filePaths: [],
                context: "docker pull",
              }],
              infraSignals: {
                matches: [{
                  error: "toomanyrequests: docker rate limit exceeded",
                  category: "docker-rate-limit",
                  confidence: 0.95,
                  matchedPattern: "toomanyrequests",
                  signature: "sig-1",
                }],
                unmatched: [],
                patternsChecked: 25,
              },
            }],
          }),
          collectIntermittentSignalsFn: async () => ({
            retry: {
              currentRunId: 123,
              currentAttempt: 1,
              currentConclusion: "failure",
              previousAttempts: [],
              isRetry: false,
              previousAttemptFailed: false,
              retriedAndPassed: false,
              retriedAndFailed: false,
              signal: "FIRST_ATTEMPT",
              headSha: "deadbeef",
              evidence: "first attempt",
            },
            errorHistory: {
              recurringErrors: [],
              newErrors: [],
              summary: {
                totalCurrentErrors: 1,
                recurringCount: 0,
                newCount: 0,
                runsChecked: 0,
                historySource: "none",
                verdict: "No errors to analyze.",
              },
            },
            jobHistory: null,
            summary: {
              intermittentEvidence: [],
              codeBreakEvidence: [],
              confidenceHint: "insufficient_data",
              recommendRetry: false,
              notes: [],
            },
          }),
          fetchRunMetadata: async () => ({
            headSha: "deadbeef",
            branch: "refs/heads/main",
            workflowName: "Example CI",
          }),
        }
      );

      expect(result.dryRun).toBe(true);
      expect(result.jobs[0]?.classification).toBe("infra");
      expect(result.jobs[0]?.captureStatus).toBeUndefined();
    } finally {
      if (previousToken !== undefined) {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });

  it("emits unknown when the deterministic lane cannot prove a root cause", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    delete process.env.POSTHOG_PROJECT_TOKEN;

    try {
      const result = await autoTriageToPostHog(
        {
          repo: "owner/repo",
          runId: 456,
          dryRun: true,
        },
        {
          runDeepLogsFn: async () => ({
            runId: "456",
            repo: "owner/repo",
            failedJobs: 1,
            totalErrors: 1,
            infraPatternMatches: 0,
            unmatchedErrors: 1,
            note: "one unmatched",
            jobs: [{
              jobId: 9,
              jobName: "Backend Tests",
              started: "2026-03-22T10:00:00Z",
              completed: "2026-03-22T10:00:05Z",
              logSource: "github",
              summary: "1 step failed",
              logLines: 10,
              failedSteps: [{ name: "Run tests", exitCode: 1, output: "TypeError: undefined is not a function" }],
              errors: [{
                message: "TypeError: undefined is not a function",
                signature: "sig-9",
                filePaths: ["backend/core/pipeline.ts"],
                context: "traceback",
              }],
              infraSignals: {
                matches: [],
                unmatched: [{
                  error: "TypeError: undefined is not a function",
                  signature: "sig-9",
                }],
                patternsChecked: 25,
              },
            }],
          }),
          collectIntermittentSignalsFn: async () => ({
            retry: {
              currentRunId: 456,
              currentAttempt: 1,
              currentConclusion: "failure",
              previousAttempts: [],
              isRetry: false,
              previousAttemptFailed: false,
              retriedAndPassed: false,
              retriedAndFailed: false,
              signal: "PERSISTENT_FAILURE",
              headSha: "cafebabe",
              evidence: "retry stayed red",
            },
            errorHistory: {
              recurringErrors: [],
              newErrors: [{
                signature: "sig-9",
                normalizedError: "typeerror undefined is not a function",
                matchCount: 0,
                isRecurring: false,
              }],
              summary: {
                totalCurrentErrors: 1,
                recurringCount: 0,
                newCount: 1,
                runsChecked: 0,
                historySource: "none",
                verdict: "ALL NEW",
              },
            },
            jobHistory: null,
            summary: {
              intermittentEvidence: [],
              codeBreakEvidence: [
                "Retry on the same SHA failed again, so the break is persistent.",
                "1 current error signature is new in recent history.",
              ],
              confidenceHint: "lean_code_break",
              recommendRetry: false,
              notes: [],
            },
          }),
          fetchRunMetadata: async () => ({
            headSha: "cafebabe",
            branch: "refs/heads/main",
            workflowName: "Example CI",
          }),
        }
      );

      expect(result.jobs[0]?.classification).toBe("unknown");
      expect(result.jobs[0]?.confidence).toBe("low");
      expect(result.jobs[0]?.event.suggestedAction).toContain("No deterministic root cause was proven");
      expect(result.jobs[0]?.event.triageVersion).toBe("baseline-v1");
    } finally {
      if (previousToken !== undefined) {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });
});
