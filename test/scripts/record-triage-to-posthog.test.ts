import { describe, expect, it } from "bun:test";
import {
  buildTriageEvent,
  recordTriageToPostHog,
} from "../../.claude/skills/ci-culprit-scout/scripts/record-triage-to-posthog";

const sampleInput = {
  repo: "owner/repo",
  runId: "123",
  classification: "code-break" as const,
  confidence: "high" as const,
  summary: "A regression in pipeline initialization broke the tests.",
  failedJobs: [{ name: "Backend Tests", exitCode: 1 }],
  errors: [
    { message: "TypeError: undefined is not a function", category: "runtime" },
    { message: "TypeError: undefined is not a function", category: "runtime" },
  ],
  primaryError: {
    message: "TypeError: undefined is not a function",
    category: "runtime",
    reason: "This is the first application-level failure in the stack trace.",
  },
  suspects: [
    {
      sha: "abc1234",
      author: "alice",
      message: "refactor pipeline startup",
      reason: "Touches the failing code path",
    },
  ],
  suggestedAction: "Inspect the pipeline initialization diff before retrying.",
};

describe("record-triage-to-posthog", () => {
  it("builds an agent-v1 event from the final report", () => {
    const event = buildTriageEvent(sampleInput, "Backend Tests");

    expect(event.jobName).toBe("Backend Tests");
    expect(event.classification).toBe("code-break");
    expect(event.triageVersion).toBe("agent-v1");
    expect(event.culpritSha).toBe("abc1234");
    expect(event.culpritAuthor).toBe("alice");
    expect(event.errorSignatures).toHaveLength(1);
    expect(event.matchedCategories).toEqual(["runtime"]);
    // errorCount defaults to errors.length when not explicitly provided
    expect(event.errorCount).toBe(2);
    expect(event.primaryErrorMessage).toBe("TypeError: undefined is not a function");
    expect(event.primaryErrorCategory).toBe("runtime");
    expect(event.primaryErrorReason).toContain("first application-level failure");
  });

  it("passes through enrichment metadata when provided", () => {
    const enrichedInput = {
      ...sampleInput,
      htmlUrl: "https://github.com/owner/repo/actions/runs/123",
      totalJobCount: 4,
      failedJobCount: 1,
      errorCount: 5,
      investigationDurationMs: 9500,
      logSource: "posthog" as const,
    };
    const event = buildTriageEvent(enrichedInput, "Backend Tests");

    expect(event.htmlUrl).toBe("https://github.com/owner/repo/actions/runs/123");
    expect(event.totalJobCount).toBe(4);
    expect(event.failedJobCount).toBe(1);
    expect(event.errorCount).toBe(5);
    expect(event.investigationDurationMs).toBe(9500);
    expect(event.logSource).toBe("posthog");
  });

  it("leaves enrichment fields undefined when not provided", () => {
    const event = buildTriageEvent(sampleInput, "Backend Tests");

    expect(event.htmlUrl).toBeUndefined();
    expect(event.totalJobCount).toBeUndefined();
    expect(event.failedJobCount).toBeUndefined();
    expect(event.investigationDurationMs).toBeUndefined();
    expect(event.logSource).toBeUndefined();
  });

  it("records successfully when PostHog is configured", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    process.env.POSTHOG_PROJECT_TOKEN = "phc_test";

    try {
      const result = await recordTriageToPostHog(sampleInput, {
        sendCapturePayloadFn: async () => ({
          status: 200,
          url: "https://eu.i.posthog.com/capture/",
        }),
      });

      expect(result.recorded).toBe(true);
      expect(result.skipped).toBe(false);
      expect(result.status).toBe(200);
      expect(result.event?.triageVersion).toBe("agent-v1");
    } finally {
      if (previousToken === undefined) {
        delete process.env.POSTHOG_PROJECT_TOKEN;
      } else {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });

  it("skips cleanly when PostHog is not configured", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    delete process.env.POSTHOG_PROJECT_TOKEN;

    try {
      const result = await recordTriageToPostHog(sampleInput);

      expect(result.recorded).toBe(false);
      expect(result.skipped).toBe(true);
      expect(result.reason).toContain("POSTHOG_PROJECT_TOKEN");
    } finally {
      if (previousToken !== undefined) {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });

  it("skips instead of failing when capture throws", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    process.env.POSTHOG_PROJECT_TOKEN = "phc_test";

    try {
      const result = await recordTriageToPostHog(sampleInput, {
        sendCapturePayloadFn: async () => {
          throw new Error("network down");
        },
      });

      expect(result.recorded).toBe(false);
      expect(result.skipped).toBe(true);
      expect(result.reason).toContain("network down");
    } finally {
      if (previousToken === undefined) {
        delete process.env.POSTHOG_PROJECT_TOKEN;
      } else {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });
});
