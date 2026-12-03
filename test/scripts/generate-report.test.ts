import { describe, expect, it } from "bun:test";
import {
  normalizeGenerateReportInput,
  renderGenerateReportHtml,
  type GenerateReportInput,
} from "../../.claude/skills/ci-culprit-scout/scripts/generate-report";
import type { TriageReport } from "../../src/report/formatter";

function makeFormatterReport(overrides: Partial<TriageReport> = {}): TriageReport {
  return {
    repo: "example-org/example-app",
    runId: "23298275686",
    classification: "code-break",
    confidence: "high",
    summary: "TypeError in pipeline.py:87 caused by a refactor.",
    failedJobs: [{ name: "Backend Tests", exitCode: 1 }],
    errors: [{ message: "TypeError: 'NoneType' object is not callable" }],
    suspects: [
      {
        sha: "abc1234deadbeef",
        author: "alice",
        message: "refactor pipeline chunking logic",
        reason: "Changed pipeline.py which appears in the stack trace",
      },
    ],
    suggestedAction: "Check chunker initialization in the pipeline constructor.",
    ...overrides,
  };
}

describe("generate-report contract", () => {
  it("accepts formatter-shaped triage reports without legacy HTML-only fields", () => {
    const normalized = normalizeGenerateReportInput(makeFormatterReport());

    expect(normalized.title).toBe("CI Failure: Code Break Issue");
    expect(normalized.classificationLabel).toBe("Code Break");
    expect(normalized.confidencePercent).toBe(95);
    expect(normalized.jobs).toEqual([
      { name: "Backend Tests", status: "fail", exitCode: 1, duration: "N/A" },
    ]);
    expect(normalized.fixDescription).toBe(
      "Check chunker initialization in the pipeline constructor."
    );

    const html = renderGenerateReportHtml(normalized);
    expect(html).toContain("CI Triage Report");
    expect(html).toContain("Code Break");
    expect(html).toContain("Run 23298275686");
    expect(html).toContain("Backend Tests");
    expect(html).toContain("TypeError: &#039;NoneType&#039; object is not callable");
    expect(html).toContain("alice");
    expect(html).toContain("Changed pipeline.py which appears in the stack trace");
    expect(html).toContain("Check chunker initialization in the pipeline constructor.");
  });

  it("still renders legacy HTML metadata when it is provided", () => {
    const input: GenerateReportInput = {
      ...makeFormatterReport({ classification: "infra", confidence: "medium" }),
      title: "Custom title",
      branch: "main",
      sha: "deadbeefcafefeed",
      timestamp: "2026-03-21T12:00:00Z",
      jobs: [
        {
          name: "Backend Tests",
          status: "fail",
          exitCode: 1,
          duration: "2m 48s",
        },
      ],
      fix: {
        description: "Retry after refreshing the Docker Hub token.",
        command: "gh auth refresh -h github.com -s repo",
      },
    };

    const html = renderGenerateReportHtml(normalizeGenerateReportInput(input));
    expect(html).toContain("Custom title");
    expect(html).toContain("main");
    expect(html).toContain("deadbeefcafefeed");
    expect(html).toContain("2m 48s");
    expect(html).toContain("gh auth refresh -h github.com -s repo");
  });
});
