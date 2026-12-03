import { describe, expect, it } from "bun:test";
import { finalizeTriage } from "../../.claude/skills/ci-culprit-scout/scripts/finalize-triage";

const sampleInput = {
  repo: "owner/repo",
  runId: "123",
  classification: "code-break" as const,
  confidence: "high" as const,
  summary: "A regression in pipeline initialization broke the tests.",
  failedJobs: [{ name: "Backend Tests", exitCode: 1 }],
  errors: [
    { message: "TypeError: undefined is not a function", category: "runtime", filepath: "src/pipeline.ts" },
  ],
  primaryError: {
    message: "TypeError: undefined is not a function",
    category: "runtime",
    filepath: "src/pipeline.ts",
    reason: "This is the first application-level failure and matches the failing diff.",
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

describe("finalize-triage", () => {
  it("renders markdown and records best-effort when PostHog is configured", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    process.env.POSTHOG_PROJECT_TOKEN = "phc_test";

    try {
      const result = await finalizeTriage(sampleInput, {
        sendCapturePayloadFn: async () => ({
          status: 200,
          url: "https://eu.i.posthog.com/capture/",
        }),
      });

      expect(result.markdown).toContain("##");
      expect(result.markdown).toContain("CI Failure");
      expect(result.markdown).toContain("Backend Tests");
      expect(result.markdown).toContain("alice");
      expect(result.markdown).toContain("Agent Primary Error");
      expect(result.markdown).toContain("matches the failing diff");
      expect(result.posthog.recorded).toBe(true);
      expect(result.posthog.event?.triageVersion).toBe("agent-v1");
      expect(result.posthog.event?.primaryErrorMessage).toBe("TypeError: undefined is not a function");
    } finally {
      if (previousToken === undefined) {
        delete process.env.POSTHOG_PROJECT_TOKEN;
      } else {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });

  it("still returns the markdown report when PostHog is unavailable", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    delete process.env.POSTHOG_PROJECT_TOKEN;

    try {
      const result = await finalizeTriage(sampleInput);

      expect(result.markdown).toContain("Suggested Action");
      expect(result.posthog.recorded).toBe(false);
      expect(result.posthog.skipped).toBe(true);
      expect(result.posthog.reason).toContain("POSTHOG_PROJECT_TOKEN");
    } finally {
      if (previousToken !== undefined) {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });

  it("falls back to the first extracted error when no primaryError is provided", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    process.env.POSTHOG_PROJECT_TOKEN = "phc_test";

    try {
      const result = await finalizeTriage(
        {
          ...sampleInput,
          primaryError: undefined,
        },
        {
          sendCapturePayloadFn: async () => ({
            status: 200,
            url: "https://eu.i.posthog.com/capture/",
          }),
        }
      );

      expect(result.posthog.event?.primaryErrorMessage).toBe("TypeError: undefined is not a function");
      expect(result.posthog.event?.primaryErrorReason).toBeUndefined();
    } finally {
      if (previousToken === undefined) {
        delete process.env.POSTHOG_PROJECT_TOKEN;
      } else {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });
});
