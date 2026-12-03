import { afterEach, describe, expect, it } from "bun:test";
import {
  collectIntermittentSignals,
} from "../../src/investigation/collect-intermittent-signals";
import { createErrorSignature } from "../../src/utils/error-signature";

describe("collect-intermittent-signals script", () => {
  const originalApiKey = process.env.POSTHOG_API_KEY;

  afterEach(() => {
    if (originalApiKey == null) {
      delete process.env.POSTHOG_API_KEY;
    } else {
      process.env.POSTHOG_API_KEY = originalApiKey;
    }
  });

  it("combines retry, recurring signatures, and mixed job history into intermittent evidence", async () => {
    process.env.POSTHOG_API_KEY = "phx_test";
    const recurringSignature = createErrorSignature("TypeError: boom");

    const result = await collectIntermittentSignals(
      {
        repo: "owner/repo",
        runId: 500,
        jobName: "CI Tests",
        currentErrors: ["TypeError: boom"],
        branch: "refs/heads/main",
        workflowName: "CI",
        historyProvider: "posthog",
      },
      {
        runGhApiJson: async <T,>(endpoint: string): Promise<T> => {
          if (endpoint === "repos/owner/repo/actions/runs/500") {
            return {
              id: 500,
              run_attempt: 2,
              conclusion: "success",
              head_sha: "abc1234",
              status: "completed",
            } as T;
          }

          if (endpoint === "repos/owner/repo/actions/runs/500/attempts/1") {
            return {
              id: 499,
              run_attempt: 1,
              conclusion: "failure",
              head_sha: "abc1234",
              status: "completed",
            } as T;
          }

          throw new Error(`Unexpected endpoint: ${endpoint}`);
        },
        runPostHogQuery: async ({ args }) => {
          const query = String(
            (args.query as { query?: string })?.query ?? ""
          );
          if (query.includes("event = 'ci-failure-analysis'")) {
            return {
              results: [
                {
                  run_id: "400",
                  head_sha: "old1111",
                  error_signatures: [recurringSignature],
                },
                {
                  run_id: "401",
                  head_sha: "old2222",
                  error_signatures: [recurringSignature],
                },
              ],
            };
          }

          if (query.includes("event = 'ci-metrics-job'")) {
            return {
              results: [
                {
                  conclusion: "failure",
                  sha: "old1111",
                  branch: "refs/heads/main",
                  run_id: "401",
                  workflow_name: "CI",
                  completed_at: "2026-03-22T10:00:00Z",
                },
                {
                  conclusion: "success",
                  sha: "old2222",
                  branch: "refs/heads/main",
                  run_id: "400",
                  workflow_name: "CI",
                  completed_at: "2026-03-22T09:00:00Z",
                },
                {
                  conclusion: "failure",
                  sha: "old3333",
                  branch: "refs/heads/main",
                  run_id: "399",
                  workflow_name: "CI",
                  completed_at: "2026-03-22T08:00:00Z",
                },
                {
                  conclusion: "success",
                  sha: "old4444",
                  branch: "refs/heads/main",
                  run_id: "398",
                  workflow_name: "CI",
                  completed_at: "2026-03-22T07:00:00Z",
                },
              ],
            };
          }

          throw new Error(`Unexpected query: ${query}`);
        },
      }
    );

    expect(result.retry.signal).toBe("PROVEN_INTERMITTENT");
    expect(result.errorHistory.summary.historySource).toBe("posthog");
    expect(result.errorHistory.summary.recurringCount).toBe(1);
    expect(result.jobHistory?.signal.likelyIntermittent).toBe(true);
    expect(result.summary.confidenceHint).toBe("strongly_intermittent");
    expect(result.summary.recommendRetry).toBe(false);
    expect(result.summary.intermittentEvidence).toHaveLength(3);
  });

  it("leans code-break when retry stays red and signatures are new", async () => {
    delete process.env.POSTHOG_API_KEY;

    const result = await collectIntermittentSignals(
      {
        repo: "owner/repo",
        runId: 500,
        jobName: "CI Tests",
        currentErrors: ["BrandNewError: boom"],
        historyProvider: "github",
      },
      {
        runGhApiJson: async <T,>(endpoint: string): Promise<T> => {
          if (endpoint === "repos/owner/repo/actions/runs/500") {
            return {
              id: 500,
              run_attempt: 2,
              conclusion: "failure",
              head_sha: "abc1234",
              status: "completed",
            } as T;
          }

          if (endpoint === "repos/owner/repo/actions/runs/500/attempts/1") {
            return {
              id: 499,
              run_attempt: 1,
              conclusion: "failure",
              head_sha: "abc1234",
              status: "completed",
            } as T;
          }

          throw new Error(`Unexpected endpoint: ${endpoint}`);
        },
        runGhApiText: async (args: string[]) => {
          const command = args.join(" ");
          if (command.includes("gh run list")) {
            return {
              exitCode: 0,
              stdout: JSON.stringify([]),
              stderr: "",
            };
          }

          throw new Error(`Unexpected gh text command: ${command}`);
        },
      }
    );

    expect(result.retry.signal).toBe("PERSISTENT_FAILURE");
    expect(result.errorHistory.summary.newCount).toBe(1);
    expect(result.jobHistory).toBeNull();
    expect(result.summary.confidenceHint).toBe("lean_code_break");
    expect(result.summary.recommendRetry).toBe(false);
    expect(result.summary.codeBreakEvidence.length).toBeGreaterThanOrEqual(2);
  });

  it("does not upgrade weak recurring history into strongly intermittent confidence", async () => {
    process.env.POSTHOG_API_KEY = "phx_test";
    const recurringSignature = createErrorSignature("TypeError: boom");

    const result = await collectIntermittentSignals(
      {
        repo: "owner/repo",
        runId: 500,
        jobName: "CI Tests",
        currentErrors: ["TypeError: boom"],
        historyProvider: "auto",
      },
      {
        runGhApiJson: async <T,>(endpoint: string): Promise<T> => {
          if (endpoint === "repos/owner/repo/actions/runs/500") {
            return {
              id: 500,
              run_attempt: 1,
              conclusion: "failure",
              head_sha: "abc1234",
              status: "completed",
            } as T;
          }

          throw new Error(`Unexpected endpoint: ${endpoint}`);
        },
        runPostHogQuery: async ({ args }) => {
          const query = String(
            (args.query as { query?: string })?.query ?? ""
          );
          if (query.includes("event = 'ci-failure-analysis'")) {
            return {
              results: [
                {
                  run_id: "400",
                  head_sha: "old1111",
                  error_signatures: [recurringSignature],
                },
                {
                  run_id: "401",
                  head_sha: "old2222",
                  error_signatures: [recurringSignature],
                },
              ],
            };
          }

          if (query.includes("event = 'ci-metrics-job'")) {
            return {
              results: [
                {
                  conclusion: "failure",
                  sha: "old1111",
                  branch: "refs/heads/main",
                  run_id: "401",
                  workflow_name: "CI",
                  completed_at: "2026-03-22T10:00:00Z",
                },
                {
                  conclusion: "success",
                  sha: "old2222",
                  branch: "refs/heads/main",
                  run_id: "400",
                  workflow_name: "CI",
                  completed_at: "2026-03-22T09:00:00Z",
                },
              ],
            };
          }

          throw new Error(`Unexpected query: ${query}`);
        },
      }
    );

    expect(result.errorHistory.summary.recurringCount).toBe(1);
    expect(result.jobHistory?.signal.mixedHistory).toBe(true);
    expect(result.summary.confidenceHint).not.toBe("strongly_intermittent");
    expect(result.summary.confidenceHint).toBe("lean_intermittent");
  });
});
