import { describe, expect, it } from "bun:test";
import { queryCiHistory } from "../../.claude/skills/ci-culprit-scout/scripts/query-ci-history";

describe("query-ci-history", () => {
  function requireFirst<T>(items: T[]): T {
    const item = items[0];
    if (item === undefined) {
      throw new Error("Expected at least one item.");
    }

    return item;
  }

  it("returns recent failures via a semantic history query", async () => {
    const previousKey = process.env.POSTHOG_API_KEY;
    process.env.POSTHOG_API_KEY = "phx_test";

    try {
      const result = await queryCiHistory(
        {
          queryType: "recent_failures",
          repo: "owner/repo",
          hoursBack: 24,
          limit: 5,
        },
        {
          runPostHogQuery: async () => ({
            results: [
              {
                run_id: "123",
                job_name: "Backend Tests",
                sha: "abc1234",
                branch: "refs/heads/main",
                repo: "owner/repo",
                conclusion: "failure",
                timestamp: "2026-03-22T12:00:00Z",
              },
            ],
          }),
        }
      );

      if (result.queryType !== "recent_failures") {
        throw new Error(`Expected recent_failures, got ${result.queryType}`);
      }

      expect(result.count).toBe(1);
      const firstFailure = requireFirst(result.failures);
      expect(firstFailure.job_name).toBe("Backend Tests");
    } finally {
      if (previousKey === undefined) {
        delete process.env.POSTHOG_API_KEY;
      } else {
        process.env.POSTHOG_API_KEY = previousKey;
      }
    }
  });

  it("delegates job history queries to the existing job history helper", async () => {
    const previousKey = process.env.POSTHOG_API_KEY;
    process.env.POSTHOG_API_KEY = "phx_test";

    try {
      const result = await queryCiHistory(
        {
          queryType: "job_history",
          repo: "owner/repo",
          jobName: "Backend Tests",
          branch: "refs/heads/main",
        },
        {
          runPostHogQuery: async () => ({
            results: [
              {
                conclusion: "success",
                sha: "abc1234",
                branch: "refs/heads/main",
                run_id: "100",
                workflow_name: "CI",
                started_at: "2026-03-22T10:00:00Z",
                completed_at: "2026-03-22T10:05:00Z",
                actor: "alice",
                timestamp: "2026-03-22T10:05:00Z",
              },
              {
                conclusion: "failure",
                sha: "def5678",
                branch: "refs/heads/main",
                run_id: "99",
                workflow_name: "CI",
                started_at: "2026-03-21T10:00:00Z",
                completed_at: "2026-03-21T10:05:00Z",
                actor: "alice",
                timestamp: "2026-03-21T10:05:00Z",
              },
            ],
          }),
        }
      );

      if (result.queryType !== "job_history") {
        throw new Error(`Expected job_history, got ${result.queryType}`);
      }

      expect(result.result.signal.sampleSize).toBe(2);
      expect(result.result.summary.verdict).toContain("MIXED HISTORY");
    } finally {
      if (previousKey === undefined) {
        delete process.env.POSTHOG_API_KEY;
      } else {
        process.env.POSTHOG_API_KEY = previousKey;
      }
    }
  });

  it("returns the last green SHA for a job", async () => {
    const previousKey = process.env.POSTHOG_API_KEY;
    process.env.POSTHOG_API_KEY = "phx_test";

    try {
      const result = await queryCiHistory(
        {
          queryType: "last_green",
          repo: "owner/repo",
          jobName: "Backend Tests",
          branch: "refs/heads/main",
          failureTimestamp: "2026-03-22T12:00:00Z",
        },
        {
          runPostHogQuery: async () => ({
            results: [
              {
                last_green_sha: "abc1234deadbeef",
                timestamp: "2026-03-22T09:00:00Z",
              },
            ],
          }),
        }
      );

      if (result.queryType !== "last_green") {
        throw new Error(`Expected last_green, got ${result.queryType}`);
      }

      expect(result.lastGreen?.last_green_sha).toBe("abc1234deadbeef");
      expect(result.summary).toContain("abc1234dead");
    } finally {
      if (previousKey === undefined) {
        delete process.env.POSTHOG_API_KEY;
      } else {
        process.env.POSTHOG_API_KEY = previousKey;
      }
    }
  });
});
