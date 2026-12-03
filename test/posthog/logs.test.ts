import { describe, it, expect } from "bun:test";
import {
  buildLogsPayload,
  buildLogsCurlCommand,
  type CIJobLogEvent,
} from "../../src/posthog/logs";

const sampleLogEvent: CIJobLogEvent = {
  repo: "example-org/example-app",
  runId: "12345678",
  runAttempt: 2,
  jobId: "98765",
  jobName: "test-backend",
  log: "##[error]TypeError: boom\nTraceback...",
  headSha: "abc1234def5678",
  branch: "main",
  workflowName: "Example CI",
  actor: "example-org",
  eventName: "push",
  startedAt: "2026-03-22T10:00:00Z",
  completedAt: "2026-03-22T10:01:00Z",
};

describe("PostHog Logs", () => {
  describe("buildLogsPayload", () => {
    it("uses the EU logs endpoint by default", () => {
      const { url } = buildLogsPayload(sampleLogEvent);
      expect(url).toBe("https://eu.i.posthog.com/i/v1/logs");
    });

    it("builds an OTLP payload with CI metadata", () => {
      const { body } = buildLogsPayload(sampleLogEvent);
      const parsed = JSON.parse(body);
      const resourceAttributes = parsed.resourceLogs[0].resource.attributes;
      const logRecord = parsed.resourceLogs[0].scopeLogs[0].logRecords[0];

      expect(resourceAttributes).toContainEqual({
        key: "service.name",
        value: { stringValue: "example-org/example-app" },
      });
      expect(resourceAttributes).toContainEqual({
        key: "ci.provider",
        value: { stringValue: "github-actions" },
      });

      expect(logRecord.body.stringValue).toContain("TypeError: boom");
      expect(logRecord.severityText).toBe("ERROR");
      expect(logRecord.attributes).toContainEqual({
        key: "ci.run_id",
        value: { stringValue: "12345678" },
      });
      expect(logRecord.attributes).toContainEqual({
        key: "ci.job_name",
        value: { stringValue: "test-backend" },
      });
      expect(logRecord.attributes).toContainEqual({
        key: "ci.head_sha",
        value: { stringValue: "abc1234def5678" },
      });
    });

    it("allows overriding the logs endpoint and provider", () => {
      const { url, body } = buildLogsPayload(
        { ...sampleLogEvent, provider: "buildkite" },
        { logsUrl: "https://logs.example.com/i/v1/logs" }
      );
      const parsed = JSON.parse(body);
      expect(url).toBe("https://logs.example.com/i/v1/logs");
      expect(parsed.resourceLogs[0].resource.attributes).toContainEqual({
        key: "ci.provider",
        value: { stringValue: "buildkite" },
      });
    });

    it("truncates oversized log bodies to stay under the OTLP payload budget", () => {
      const oversizedLog = "A".repeat(520_000);
      const { body } = buildLogsPayload({ ...sampleLogEvent, log: oversizedLog });
      const parsed = JSON.parse(body);
      const logBody = parsed.resourceLogs[0].scopeLogs[0].logRecords[0].body.stringValue as string;

      expect(logBody.length).toBeLessThan(520_000);
      expect(logBody).toContain("[truncated");
    });
  });

  describe("buildLogsCurlCommand", () => {
    it("uses the project token env var by default", () => {
      const cmd = buildLogsCurlCommand(sampleLogEvent);
      expect(cmd).toContain('POSTHOG_PROJECT_TOKEN="${POSTHOG_PROJECT_TOKEN:?POSTHOG_PROJECT_TOKEN is required}"');
      expect(cmd).toContain("Authorization: Bearer $POSTHOG_PROJECT_TOKEN");
    });

    it("posts to the logs endpoint with JSON body", () => {
      const cmd = buildLogsCurlCommand(sampleLogEvent);
      expect(cmd).toContain("https://eu.i.posthog.com/i/v1/logs");
      expect(cmd).toContain("Content-Type: application/json");
      expect(cmd).toContain("--data-binary");
    });
  });
});
