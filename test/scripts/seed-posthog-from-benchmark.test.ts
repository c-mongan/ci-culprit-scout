import { describe, expect, it } from "bun:test";
import { join } from "path";
import { runBunScript } from "../helpers/run-bun-script";

describe("seed-posthog-from-benchmark", () => {
  it("prints a dry-run benchmark summary without requiring a PostHog token", async () => {
    const previousToken = process.env.POSTHOG_PROJECT_TOKEN;
    delete process.env.POSTHOG_PROJECT_TOKEN;

    try {
      const result = await runBunScript(
        join("scripts/seed-posthog-from-benchmark.ts"),
        {
          args: ["--dry-run"],
          env: {},
        }
      );

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("Loaded 89 proven benchmark cases");
      expect(result.stdout).toContain("Sending 2 events per case");
      expect(result.stdout).toContain("Repos: 27");
      expect(result.stdout).toContain("baseline-v1:");
      expect(result.stdout).toContain("agent-v1:");
      expect(result.stdout).toContain("pydantic-revert-v1-comments");
    } finally {
      if (previousToken === undefined) {
        delete process.env.POSTHOG_PROJECT_TOKEN;
      } else {
        process.env.POSTHOG_PROJECT_TOKEN = previousToken;
      }
    }
  });
});
