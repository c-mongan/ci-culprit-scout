import { afterEach, describe, expect, it } from "bun:test";
import {
  checkJobHistory,
  type CheckJobHistoryInput,
} from "../../src/investigation/check-job-history";

describe("check-job-history script", () => {
  const originalApiKey = process.env.POSTHOG_API_KEY;

  function requireFirst<T>(items: T[]): T {
    const item = items[0];
    if (item === undefined) {
      throw new Error("Expected at least one item.");
    }

    return item;
  }

  afterEach(() => {
    if (originalApiKey == null) {
      delete process.env.POSTHOG_API_KEY;
    } else {
      process.env.POSTHOG_API_KEY = originalApiKey;
    }
  });

  it("builds intermittent signals from PostHog query results", async () => {
    process.env.POSTHOG_API_KEY = "phx_test";

    const result = await checkJobHistory(
      {
        repo: "owner/repo",
        jobName: "CI Tests",
        branch: "main",
      },
      async () => ({
        columns: [
          "conclusion",
          "sha",
          "branch",
          "run_id",
          "workflow_name",
          "started_at",
          "completed_at",
          "actor",
          "timestamp",
        ],
        results: [
          ["failure", "a1", "main", "101", "CI", "2026-03-22T10:00:00Z", "2026-03-22T10:05:00Z", "conor", "2026-03-22T10:05:00Z"],
          ["success", "b2", "main", "100", "CI", "2026-03-22T09:00:00Z", "2026-03-22T09:04:00Z", "conor", "2026-03-22T09:04:00Z"],
          ["failure", "c3", "main", "99", "CI", "2026-03-22T08:00:00Z", "2026-03-22T08:03:00Z", "conor", "2026-03-22T08:03:00Z"],
          ["success", "d4", "main", "98", "CI", "2026-03-22T07:00:00Z", "2026-03-22T07:02:00Z", "conor", "2026-03-22T07:02:00Z"],
        ],
      })
    );

    expect(result.summary.historySource).toBe("posthog");
    expect(result.summary.runsChecked).toBe(4);
    expect(result.signal.failureRatePct).toBe(50);
    expect(result.signal.currentStreak).toEqual({ type: "failure", length: 1 });
    expect(result.signal.mixedHistory).toBe(true);
    expect(result.signal.likelyIntermittent).toBe(true);
    expect(result.summary.verdict).toContain("LIKELY INTERMITTENT");
  });

  it("normalizes object-shaped query results and skips incomplete rows", async () => {
    process.env.POSTHOG_API_KEY = "phx_test";

    const result = await checkJobHistory(
      {
        repo: "owner/repo",
        jobName: "Lint",
        workflowName: "CI",
      },
      async () => ({
        results: [
          {
            conclusion: "failure",
            sha: "abc123",
            branch: "main",
            run_id: "200",
            workflow_name: "CI",
            completed_at: "2026-03-22T10:00:00Z",
          },
          {
            conclusion: "",
            sha: "ignored",
            completed_at: "2026-03-22T09:00:00Z",
          },
        ],
      })
    );

    expect(result.runs).toHaveLength(1);
    const firstRun = requireFirst(result.runs);
    expect(firstRun.runId).toBe("200");
    expect(result.signal.currentStreak).toEqual({ type: "failure", length: 1 });
    expect(result.summary.verdict).toContain("LIMITED SIGNAL");
  });

  it("requires a PostHog API key", async () => {
    delete process.env.POSTHOG_API_KEY;

    await expect(
      checkJobHistory({
        repo: "owner/repo",
        jobName: "CI Tests",
      } satisfies CheckJobHistoryInput)
    ).rejects.toThrow("POSTHOG_API_KEY is required");
  });

  it("matches either owner/repo or bare repo slug in the PostHog query", async () => {
    process.env.POSTHOG_API_KEY = "phx_test";
    let capturedQuery = "";

    await checkJobHistory(
      {
        repo: "example-org/example-app",
        jobName: "Backend Tests",
      },
      async ({ args }) => {
        capturedQuery = String(
          (args.query as { query?: string })?.query ?? ""
        );
        return { results: [] };
      }
    );

    expect(capturedQuery).toContain("'example-org/example-app'");
    expect(capturedQuery).toContain("'example-app'");
  });
});
