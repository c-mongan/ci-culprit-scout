import { describe, it, expect } from "bun:test";
import { createErrorSignature } from "../../src/utils/error-signature";
import {
  checkErrorHistory,
  type CheckErrorHistoryInput,
} from "../../src/investigation/check-error-history";

describe("check-error-history script", () => {
  function requireFirst<T>(items: T[]): T {
    const item = items[0];
    if (item === undefined) {
      throw new Error("Expected at least one item.");
    }

    return item;
  }

  it("detects recurring errors across different runs", async () => {
    // Mock: 2 past failed runs, both with the same TypeError
    const runGhApi = buildMockGhApi({
      runs: [
        { databaseId: 100, headSha: "aaa111", workflowName: "CI" },
        { databaseId: 101, headSha: "bbb222", workflowName: "CI" },
      ],
      jobs: {
        100: { id: 500, name: "CI Tests" },
        101: { id: 501, name: "CI Tests" },
      },
      logs: {
        500: "##[error]TypeError: 'NoneType' object is not callable",
        501: "##[error]TypeError: 'NoneType' object is not callable",
      },
    });

    const result = await checkErrorHistory(
      {
        repo: "owner/repo",
        jobName: "CI Tests",
        currentErrors: ["TypeError: 'NoneType' object is not callable"],
        currentRunId: 999,
      },
      runGhApi
    );

    expect(result.recurringErrors).toHaveLength(1);
    const recurring = requireFirst(result.recurringErrors);
    expect(recurring.isRecurring).toBe(true);
    expect(recurring.matchCount).toBe(2);
    expect(result.newErrors).toHaveLength(0);
    expect(result.summary.verdict).toContain("RECURRENT HISTORY");
  });

  it("identifies new errors not seen in history", async () => {
    // Mock: 2 past runs with a different error
    const runGhApi = buildMockGhApi({
      runs: [
        { databaseId: 100, headSha: "aaa111", workflowName: "CI" },
        { databaseId: 101, headSha: "bbb222", workflowName: "CI" },
      ],
      jobs: {
        100: { id: 500, name: "CI Tests" },
        101: { id: 501, name: "CI Tests" },
      },
      logs: {
        500: "##[error]ImportError: No module named 'foo'",
        501: "##[error]ImportError: No module named 'foo'",
      },
    });

    const result = await checkErrorHistory(
      {
        repo: "owner/repo",
        jobName: "CI Tests",
        currentErrors: ["KeyError: 'missing_field'"],
        currentRunId: 999,
      },
      runGhApi
    );

    expect(result.recurringErrors).toHaveLength(0);
    expect(result.newErrors).toHaveLength(1);
    const newError = requireFirst(result.newErrors);
    expect(newError.isRecurring).toBe(false);
    expect(result.summary.verdict).toContain("NEW");
  });

  it("handles mixed recurring and new errors", async () => {
    const runGhApi = buildMockGhApi({
      runs: [
        { databaseId: 100, headSha: "aaa111", workflowName: "CI" },
        { databaseId: 101, headSha: "bbb222", workflowName: "CI" },
      ],
      jobs: {
        100: { id: 500, name: "CI Tests" },
        101: { id: 501, name: "CI Tests" },
      },
      logs: {
        500: "##[error]TypeError: 'NoneType' object is not callable",
        501: "##[error]TypeError: 'NoneType' object is not callable",
      },
    });

    const result = await checkErrorHistory(
      {
        repo: "owner/repo",
        jobName: "CI Tests",
        currentErrors: [
          "TypeError: 'NoneType' object is not callable",
          "AssertionError: expected 5 got 4",
        ],
        currentRunId: 999,
      },
      runGhApi
    );

    expect(result.recurringErrors).toHaveLength(1);
    expect(result.newErrors).toHaveLength(1);
    expect(result.summary.verdict).toContain("MIXED");
  });

  it("handles no historical runs gracefully", async () => {
    const runGhApi = buildMockGhApi({
      runs: [],
      jobs: {},
      logs: {},
    });

    const result = await checkErrorHistory(
      {
        repo: "owner/repo",
        jobName: "CI Tests",
        currentErrors: ["TypeError: something broke"],
        currentRunId: 999,
      },
      runGhApi
    );

    expect(result.recurringErrors).toHaveLength(0);
    expect(result.newErrors).toHaveLength(1);
    expect(result.summary.runsChecked).toBe(0);
    expect(result.summary.verdict).toContain("NEW");
  });

  it("excludes the current run from history", async () => {
    // The current run ID (999) is in the list — should be excluded
    const runGhApi = buildMockGhApi({
      runs: [
        { databaseId: 999, headSha: "current", workflowName: "CI" },
        { databaseId: 100, headSha: "aaa111", workflowName: "CI" },
      ],
      jobs: {
        100: { id: 500, name: "CI Tests" },
      },
      logs: {
        500: "##[error]TypeError: something",
      },
    });

    const result = await checkErrorHistory(
      {
        repo: "owner/repo",
        jobName: "CI Tests",
        currentErrors: ["TypeError: something"],
        currentRunId: 999,
      },
      runGhApi
    );

    // Only 1 historical run (100), so matchCount=1, not recurring (needs 2+)
    expect(result.summary.runsChecked).toBe(1);
    expect(result.recurringErrors).toHaveLength(0);
    expect(result.newErrors).toHaveLength(1);
  }, 10000);

  it("uses PostHog history when available", async () => {
    const signature = createErrorSignature("TypeError: 'NoneType' object is not callable");
    const result = await checkErrorHistory(
      {
        repo: "owner/repo",
        jobName: "CI Tests",
        currentErrors: ["TypeError: 'NoneType' object is not callable"],
        currentRunId: 999,
        historyProvider: "posthog",
      },
      buildMockGhApi({ runs: [], jobs: {}, logs: {} }),
      async () => ({
        results: [
          {
            run_id: "100",
            head_sha: "aaa111",
            error_signatures: [signature],
          },
          {
            run_id: "101",
            head_sha: "bbb222",
            error_signatures: [signature],
          },
        ],
      })
    );

    expect(result.summary.historySource).toBe("posthog");
    expect(result.recurringErrors).toHaveLength(1);
    const recurring = requireFirst(result.recurringErrors);
    expect(recurring.matchCount).toBe(2);
  });

  it("falls back to GitHub when PostHog query fails in auto mode", async () => {
    const runGhApi = buildMockGhApi({
      runs: [
        { databaseId: 100, headSha: "aaa111", workflowName: "CI" },
        { databaseId: 101, headSha: "bbb222", workflowName: "CI" },
      ],
      jobs: {
        100: { id: 500, name: "CI Tests" },
        101: { id: 501, name: "CI Tests" },
      },
      logs: {
        500: "##[error]TypeError: 'NoneType' object is not callable",
        501: "##[error]TypeError: 'NoneType' object is not callable",
      },
    });

    const originalApiKey = process.env.POSTHOG_API_KEY;
    process.env.POSTHOG_API_KEY = "phx_test";
    try {
      const result = await checkErrorHistory(
        {
          repo: "owner/repo",
          jobName: "CI Tests",
          currentErrors: ["TypeError: 'NoneType' object is not callable"],
          currentRunId: 999,
          historyProvider: "auto",
        },
        runGhApi,
        async () => {
          throw new Error("PostHog unavailable");
        }
      );

      expect(result.summary.historySource).toBe("github");
      expect(result.recurringErrors).toHaveLength(1);
    } finally {
      if (originalApiKey == null) {
        delete process.env.POSTHOG_API_KEY;
      } else {
        process.env.POSTHOG_API_KEY = originalApiKey;
      }
    }
  });

  it("uses neutral wording for recurring history instead of overclaiming flakiness", async () => {
    const runGhApi = buildMockGhApi({
      runs: [
        { databaseId: 100, headSha: "aaa111", workflowName: "CI" },
        { databaseId: 101, headSha: "bbb222", workflowName: "CI" },
      ],
      jobs: {
        100: { id: 500, name: "CI Tests" },
        101: { id: 501, name: "CI Tests" },
      },
      logs: {
        500: "##[error]TypeError: 'NoneType' object is not callable",
        501: "##[error]TypeError: 'NoneType' object is not callable",
      },
    });

    const originalApiKey = process.env.POSTHOG_API_KEY;
    process.env.POSTHOG_API_KEY = "phx_test";
    try {
      const result = await checkErrorHistory(
        {
          repo: "owner/repo",
          jobName: "CI Tests",
          currentErrors: ["TypeError: 'NoneType' object is not callable"],
          currentRunId: 999,
          historyProvider: "github",
        },
        runGhApi
      );

      expect(result.summary.verdict).toContain("RECURRENT HISTORY");
      expect(result.summary.verdict).not.toContain("likely flaky");
      expect(result.summary.verdict).not.toContain("likely flaky/infra");
    } finally {
      if (originalApiKey == null) {
        delete process.env.POSTHOG_API_KEY;
      } else {
        process.env.POSTHOG_API_KEY = originalApiKey;
      }
    }
  });
});

// --- Mock builder ------------------------------------------------------------

interface MockConfig {
  runs: Array<{ databaseId: number; headSha: string; workflowName: string }>;
  jobs: Record<number, { id: number; name: string }>;
  logs: Record<number, string>;
}

function buildMockGhApi(config: MockConfig) {
  return async (args: string[]) => {
    const joined = args.join(" ");

    // gh run list
    if (joined.includes("gh run list")) {
      return {
        stdout: JSON.stringify(config.runs),
        stderr: "",
        exitCode: 0,
      };
    }

    // gh api repos/.../actions/runs/{runId}/jobs
    const jobsMatch = joined.match(/actions\/runs\/(\d+)\/jobs/);
    if (jobsMatch) {
      const runIdText = jobsMatch[1];
      if (runIdText === undefined) {
        return { stdout: "", stderr: "Missing run id", exitCode: 1 };
      }

      const runId = parseInt(runIdText, 10);
      const job = config.jobs[runId];
      if (job) {
        return {
          stdout: JSON.stringify(job) + "\n",
          stderr: "",
          exitCode: 0,
        };
      }
      return { stdout: "", stderr: "", exitCode: 0 };
    }

    // gh api repos/.../actions/jobs/{jobId}/logs
    const logMatch = joined.match(/actions\/jobs\/(\d+)\/logs/);
    if (logMatch) {
      const jobIdText = logMatch[1];
      if (jobIdText === undefined) {
        return { stdout: "", stderr: "Missing job id", exitCode: 1 };
      }

      const jobId = parseInt(jobIdText, 10);
      const log = config.logs[jobId];
      return {
        stdout: log ?? "",
        stderr: "",
        exitCode: 0,
      };
    }

    return { stdout: "", stderr: "", exitCode: 0 };
  };
}
