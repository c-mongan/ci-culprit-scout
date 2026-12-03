import { describe, expect, it } from "bun:test";
import { runDeepLogs } from "../../src/investigation/deep-logs";

describe("deep-logs", () => {
  const failedJobsStdout =
    '{"id":1,"name":"Backend Tests","conclusion":"failure","started_at":"2026-03-21T12:00:00Z","completed_at":"2026-03-21T12:01:00Z"}\n';
  const githubLog = [
    "2026-03-21T12:00:00Z ##[group]Run backend tests",
    "2026-03-21T12:00:01Z npm ERR! missing script: test",
    "2026-03-21T12:00:02Z ##[error]Process completed with exit code 1.",
  ].join("\n");

  it("surfaces gh auth failures from the jobs query", async () => {
    const runGhApi = async (args: string[]) => {
      if (args.join(" ").includes("/actions/runs/123/jobs")) {
        return {
          stdout: "",
          stderr: "HTTP 401: Requires authentication",
          exitCode: 1,
        };
      }
      throw new Error(`unexpected command: ${args.join(" ")}`);
    };

    await expect(runDeepLogs("owner/repo", "123", undefined, runGhApi)).rejects.toMatchObject({
      kind: "auth",
      exitCode: 1,
    });
  });

  it("surfaces transport failures from job log fetches", async () => {
    const runGhApi = async (args: string[]) => {
      const joined = args.join(" ");
      if (joined.includes("/actions/runs/123/jobs")) {
        return {
          stdout: failedJobsStdout,
          stderr: "",
          exitCode: 0,
        };
      }

      if (joined.includes("/actions/jobs/1/logs")) {
        return {
          stdout: "",
          stderr: "transport error: connection reset by peer",
          exitCode: 1,
        };
      }

      throw new Error(`unexpected command: ${joined}`);
    };

    await expect(runDeepLogs("owner/repo", "123", undefined, runGhApi)).rejects.toMatchObject({
      kind: "transport",
      exitCode: 1,
    });
  });

  it("uses PostHog logs before falling back to GitHub", async () => {
    const previousApiKey = process.env.POSTHOG_API_KEY;
    process.env.POSTHOG_API_KEY = "phx_test";

    const runGhApi = async (args: string[]) => {
      const joined = args.join(" ");
      if (joined.includes("/actions/runs/123/jobs")) {
        return {
          stdout: failedJobsStdout,
          stderr: "",
          exitCode: 0,
        };
      }

      throw new Error(`unexpected command: ${joined}`);
    };

    try {
      const result = await runDeepLogs(
        "owner/repo",
        "123",
        undefined,
        runGhApi,
        async () => ({
          results: [[githubLog, { "ci.run_id": "123", "ci.job_id": "1" }]],
        })
      );

      if ("error" in result) {
        throw new Error("expected deep logs report");
      }

      expect(result.jobs).toHaveLength(1);
      expect(result.jobs[0]?.logSource).toBe("posthog");
      expect(result.jobs[0]?.failedSteps).toHaveLength(1);
      expect(result.jobs[0]?.errors.some((error) => error.message.includes("missing script: test"))).toBe(true);
    } finally {
      if (previousApiKey === undefined) {
        delete process.env.POSTHOG_API_KEY;
      } else {
        process.env.POSTHOG_API_KEY = previousApiKey;
      }
    }
  });

  it("falls back to GitHub logs when PostHog has no matching record", async () => {
    const previousApiKey = process.env.POSTHOG_API_KEY;
    process.env.POSTHOG_API_KEY = "phx_test";

    const runGhApi = async (args: string[]) => {
      const joined = args.join(" ");
      if (joined.includes("/actions/runs/123/jobs")) {
        return {
          stdout: failedJobsStdout,
          stderr: "",
          exitCode: 0,
        };
      }

      if (joined.includes("/actions/jobs/1/logs")) {
        return {
          stdout: githubLog,
          stderr: "",
          exitCode: 0,
        };
      }

      throw new Error(`unexpected command: ${joined}`);
    };

    try {
      const result = await runDeepLogs(
        "owner/repo",
        "123",
        undefined,
        runGhApi,
        async () => ({
          results: [],
        })
      );

      if ("error" in result) {
        throw new Error("expected deep logs report");
      }

      expect(result.jobs).toHaveLength(1);
      expect(result.jobs[0]?.logSource).toBe("github");
      expect(result.jobs[0]?.failedSteps).toHaveLength(1);
      expect(result.jobs[0]?.errors.some((error) => error.message.includes("missing script: test"))).toBe(true);
    } finally {
      if (previousApiKey === undefined) {
        delete process.env.POSTHOG_API_KEY;
      } else {
        process.env.POSTHOG_API_KEY = previousApiKey;
      }
    }
  });
});
