import { describe, it, expect } from "bun:test";
import { formatReport, type TriageReport } from "../../src/report/formatter";

function makeReport(
  overrides: Partial<TriageReport> = {}
): TriageReport {
  return {
    repo: "example-org/example-app",
    runId: "12345",
    classification: "infra",
    confidence: "high",
    summary: "Docker rate limit hit during image pull.",
    failedJobs: [{ name: "Backend Tests", exitCode: 2 }],
    errors: [{ message: "toomanyrequests: rate limit exceeded" }],
    suggestedAction: "Wait 15 minutes or authenticate to Docker Hub.",
    ...overrides,
  };
}

describe("Report Formatter", () => {
  describe("classification emojis", () => {
    it("infra report uses wrench emoji", () => {
      const md = formatReport(makeReport({ classification: "infra" }));
      expect(md).toContain("## \u{1F527} CI Failure: Infra Issue");
    });

    it("code-break report uses red circle emoji", () => {
      const md = formatReport(
        makeReport({
          classification: "code-break",
          suspects: [
            {
              sha: "abc1234567890",
              author: "alice",
              message: "refactor pipeline",
              reason: "Changed pipeline.py which appears in error trace",
            },
          ],
        })
      );
      expect(md).toContain("## \u{1F534} CI Failure: Code Break Issue");
    });

    it("environment report uses gear emoji", () => {
      const md = formatReport(makeReport({ classification: "environment" }));
      expect(md).toContain("## \u2699\uFE0F CI Failure: Environment Issue");
    });

    it("intermittent report uses yellow circle emoji", () => {
      const md = formatReport(makeReport({ classification: "intermittent" }));
      expect(md).toContain("## \u{1F7E1} CI Failure: Intermittent Issue");
    });
  });

  describe("code-break suspects table", () => {
    it("includes suspects table for code-break with suspects", () => {
      const md = formatReport(
        makeReport({
          classification: "code-break",
          suspects: [
            {
              sha: "abc1234567890",
              author: "alice",
              message: "refactor pipeline",
              reason: "Changed pipeline.py which appears in error trace",
            },
            {
              sha: "def5678901234",
              author: "bob",
              message: "update deps",
              reason: "Bumped library version that introduced breaking change",
            },
          ],
        })
      );
      expect(md).toContain("### Suspects");
      expect(md).toContain("| # | Commit | Author | Why |");
      expect(md).toContain("`abc1234`");
      expect(md).toContain("alice");
      expect(md).toContain("| 1 |");
      expect(md).toContain("| 2 |");
    });

    it("does not render suspects section when suspects array is empty", () => {
      const md = formatReport(
        makeReport({
          classification: "code-break",
          suspects: [],
        })
      );
      expect(md).not.toContain("### Suspects");
    });

    it("does not render suspects section when suspects is undefined", () => {
      const md = formatReport(
        makeReport({
          classification: "code-break",
          suspects: undefined,
        })
      );
      expect(md).not.toContain("### Suspects");
    });

    it("does not render suspects section for non-code-break classifications", () => {
      const md = formatReport(
        makeReport({
          classification: "infra",
          suspects: [
            {
              sha: "abc1234567890",
              author: "alice",
              message: "whatever",
              reason: "some reason",
            },
          ],
        })
      );
      expect(md).not.toContain("### Suspects");
    });
  });

  describe("report structure", () => {
    it("includes classification badge with confidence", () => {
      const md = formatReport(makeReport({ confidence: "medium" }));
      expect(md).toContain("**Classification:** Infra (medium confidence)");
    });

    it("escapes backticks and newlines in markdown text", () => {
      const md = formatReport(
        makeReport({
          summary: "Use `package.json`\nthen retry the build.",
          failedJobs: [{ name: "test | linux\nnightly", exitCode: 1 }],
          errors: [{ message: "failed in `build`\nstep 2" }],
          suggestedAction: "Retry after fixing `build`.\nDo not ignore it.",
        })
      );

      expect(md).toContain("**Summary:** Use \\`package.json\\` then retry the build.");
      expect(md).toContain("| test \\| linux nightly | 1 |");
      expect(md).toContain("- ``failed in `build` step 2``");
      expect(md).toContain("Retry after fixing \\`build\\`. Do not ignore it.");
    });

    it("includes summary", () => {
      const md = formatReport(
        makeReport({ summary: "npm registry returned 503." })
      );
      expect(md).toContain("**Summary:** npm registry returned 503.");
    });

    it("includes failed jobs table", () => {
      const md = formatReport(
        makeReport({
          failedJobs: [
            { name: "Lint", exitCode: 1 },
            { name: "Unit Tests", exitCode: null },
          ],
        })
      );
      expect(md).toContain("### Failed Jobs");
      expect(md).toContain("| Lint | 1 |");
      expect(md).toContain("| Unit Tests | N/A |");
    });

    it("includes errors section", () => {
      const md = formatReport(
        makeReport({
          errors: [
            { message: "ETIMEDOUT connecting to registry", category: "network" },
            { message: "build failed" },
          ],
        })
      );
      expect(md).toContain("### Errors");
      expect(md).toContain("- `ETIMEDOUT connecting to registry` (network)");
      expect(md).toContain("- `build failed`");
    });

    it("includes the agent primary error when provided", () => {
      const md = formatReport(
        makeReport({
          primaryError: {
            message: "TypeError: undefined is not a function",
            category: "runtime",
            reason: "This is the earliest application-level exception in the failing path.",
          },
        })
      );

      expect(md).toContain("### Agent Primary Error");
      expect(md).toContain("TypeError: undefined is not a function");
      expect(md).toContain("earliest application-level exception");
    });

    it("includes suggested action", () => {
      const md = formatReport(
        makeReport({ suggestedAction: "Retry the build." })
      );
      expect(md).toContain("### Suggested Action");
      expect(md).toContain("Retry the build.");
    });

    it("includes footer with CI Culprit Scout attribution", () => {
      const md = formatReport(makeReport());
      expect(md).toContain("*\u{1F916} Triaged by CI Culprit Scout*");
    });
  });

  describe("edge cases", () => {
    it("truncates long error messages to 200 characters", () => {
      const longMessage = "A".repeat(300);
      const md = formatReport(
        makeReport({
          errors: [{ message: longMessage }],
        })
      );
      // Should contain first 200 chars + ellipsis, wrapped in backticks
      expect(md).toContain("`" + "A".repeat(200) + "\u2026`");
      expect(md).not.toContain("A".repeat(201));
    });

    it("handles pipes in job names by escaping them", () => {
      const md = formatReport(
        makeReport({
          failedJobs: [{ name: "test | linux", exitCode: 1 }],
        })
      );
      expect(md).toContain("test \\| linux");
    });

    it("short-circuits sha to 7 characters in suspects", () => {
      const md = formatReport(
        makeReport({
          classification: "code-break",
          suspects: [
            {
              sha: "abcdef1234567890abcdef1234567890abcdef12",
              author: "alice",
              message: "fix bug",
              reason: "touched failing file",
            },
          ],
        })
      );
      expect(md).toContain("`abcdef1`");
      expect(md).not.toContain("abcdef1234567890");
    });
  });
});
