import { describe, expect, it } from "bun:test";
import { join } from "path";
import { runBunScript } from "../helpers/run-bun-script";

describe("ship-job-log-to-posthog", () => {
  it("ships a failed job log to the configured PostHog Logs endpoint", async () => {
    const captured: {
      body: string;
      headers: Record<string, string>;
      method: string;
      url: string;
    }[] = [];

    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const body = await request.text();
        captured.push({
          body,
          headers: Object.fromEntries(request.headers.entries()),
          method: request.method,
          url: request.url,
        });
        return new Response("ok", { status: 200 });
      },
    });

    try {
      const logsUrl = `http://${server.hostname}:${server.port}/i/v1/logs`;
      const result = await runBunScript(
        join("scripts/ci/ship-job-log-to-posthog.ts"),
        {
          input: JSON.stringify({
            repo: "owner/repo",
            runId: "123",
            jobId: "456",
            jobName: "Backend Tests",
            log: "##[error]TypeError: boom",
            runAttempt: 2,
            headSha: "abc1234",
            branch: "main",
            workflowName: "CI",
            actor: "alice",
            eventName: "push",
            startedAt: "2026-03-22T10:00:00Z",
            completedAt: "2026-03-22T10:01:00Z",
          }),
          env: {
            POSTHOG_PROJECT_TOKEN: "phc_test",
            POSTHOG_LOGS_URL: logsUrl,
          },
        }
      );

      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({
        repo: "owner/repo",
        jobName: "Backend Tests",
        shipped: true,
        status: 200,
        logsUrl,
        bytes: "##[error]TypeError: boom".length,
        lines: 1,
      });
      expect(captured).toHaveLength(1);

      const request = captured[0]!;
      expect(request.method).toBe("POST");
      expect(request.url).toBe(logsUrl);
      expect(request.headers["content-type"]).toContain("application/json");
      expect(request.headers.authorization).toBe("Bearer phc_test");

      const parsed = JSON.parse(request.body);
      const logRecord = parsed.resourceLogs[0].scopeLogs[0].logRecords[0];
      expect(logRecord.body.stringValue).toBe("##[error]TypeError: boom");
      expect(logRecord.attributes).toContainEqual({
        key: "ci.job_name",
        value: { stringValue: "Backend Tests" },
      });
      expect(logRecord.attributes).toContainEqual({
        key: "ci.run_attempt",
        value: { stringValue: "2" },
      });
    } finally {
      server.stop();
    }
  });

  it("returns a machine-readable error when required fields are missing", async () => {
    const result = await runBunScript(join("scripts/ci/ship-job-log-to-posthog.ts"), {
      input: JSON.stringify({
        repo: "owner/repo",
        runId: "123",
        jobId: "456",
        jobName: "Backend Tests",
      }),
    });

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr)).toEqual({
      error: "Missing required fields: repo, runId, jobId, jobName, log",
    });
  });
});
