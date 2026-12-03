import { describe, it, expect } from "bun:test";
import { extractLogStructure } from "../../src/extractors/log-structure";
import { extractInfraSignals } from "../../src/extractors/infra-signals";
import { extractCommitSignals, type CommitInput } from "../../src/extractors/commit-signals";
import { formatReport, type TriageReport } from "../../src/report/formatter";
import { buildCapturePayload } from "../../src/posthog/recorder";
import { createErrorSignature } from "../../src/utils/error-signature";

// Real fixture
const markupsafeLog = await Bun.file("test/fixtures/logs/log-job-67751717878.txt").text();

describe("End-to-end pipeline", () => {
  it("full triage: raw log → structured data → report → posthog event", () => {
    // Step 1: Extract log structure
    const structure = extractLogStructure(markupsafeLog);
    expect(structure.failedSteps.length).toBeGreaterThan(0);

    // Step 2: Collect infra signals
    const errorMessages = structure.errors.map(e => e.message);
    const infraSignals = extractInfraSignals(errorMessages);

    // Dependency errors are now soft signals — code returns unmatched,
    // LLM classifies from context. The errors should be in unmatched list.
    expect(infraSignals.unmatched.length).toBeGreaterThan(0);

    // Step 3: Simulate LLM classification decision
    // The LLM would see "no wheel for current platform" in the unmatched errors
    // and classify as ENVIRONMENT (dependency/platform issue, not infra)
    const classification = "environment" as const;

    expect(classification).toBe("environment");

    // Step 4: Generate report
    const report: TriageReport = {
      repo: "example-org/example-app",
      runId: "23298275686",
      classification,
      confidence: "high",
      summary: "markupsafe 3.0.3 from PyTorch CPU index has no wheel for Python 3.12",
      failedJobs: structure.failedSteps.map(s => ({ name: s.name, exitCode: s.exitCode })),
      errors: structure.errors.map(e => ({ message: e.message })),
      suggestedAction: "Pin markupsafe to a version with cp312 wheels",
    };

    const markdown = formatReport(report);
    expect(markdown).toContain("CI Failure");
    expect(markdown).toContain("markupsafe");
    expect(markdown).toContain("CI Culprit Scout");

    // Step 5: Build PostHog event
    const payload = buildCapturePayload({
      repo: "example-org/example-app",
      runId: "23298275686",
      jobName: "Backend Tests",
      classification,
      confidence: "high",
      errorSignatures: structure.errors.map(e => createErrorSignature(e.message)),
      durationMs: 1500,
    }, "phc_test");

    expect(payload.url).toContain("posthog.com");
    const body = JSON.parse(payload.body);
    expect(body.event).toBe("ci-failure-analysis");
    expect(body.properties.classification).toBe("environment");
    expect(body.properties.error_signatures.length).toBe(structure.errors.length);
  });

  it("full triage with commit investigation (code break path)", () => {
    // Simulate a code break scenario
    const fakeLog = `2026-03-19T14:00:00.000Z ##[group]Run pytest tests/ -v
2026-03-19T14:00:01.000Z FAILED tests/core/test_pipeline.py::test_ingest
2026-03-19T14:00:01.000Z E   TypeError: 'NoneType' object is not callable
2026-03-19T14:00:01.000Z tests/core/test_pipeline.py:42: in test_ingest
2026-03-19T14:00:01.000Z backend/core/pipeline.py:87: in process
2026-03-19T14:00:01.000Z ##[error]Process completed with exit code 1.`;

    // Step 1: Extract
    const structure = extractLogStructure(fakeLog);
    expect(structure.errors.length).toBeGreaterThan(0);

    // Step 2: Infra signals — should NOT match
    const infraSignals = extractInfraSignals(structure.errors.map(e => e.message));
    expect(infraSignals.matches.length).toBe(0);
    expect(infraSignals.unmatched.length).toBeGreaterThan(0);

    // Step 3: Commit signals
    const commits: CommitInput[] = [
      {
        sha: "abc1234",
        author: "alice",
        message: "refactor pipeline chunking logic",
        files: [
          { path: "backend/core/pipeline.py", additions: 45, deletions: 12 },
        ],
        timestamp: "2026-03-19T13:50:00Z",
      },
      {
        sha: "def5678",
        author: "bob",
        message: "update docs",
        files: [{ path: "README.md", additions: 5, deletions: 2 }],
        timestamp: "2026-03-19T13:45:00Z",
      },
    ];

    const errorInfo = {
      message: structure.errors[0]!.message,
      filePaths: structure.errors[0]!.filePaths,
    };

    const commitSignals = extractCommitSignals(commits, errorInfo);

    // Alice's commit should have file overlap (backend/core/pipeline.py in stack trace)
    const alice = commitSignals.find(c => c.sha === "abc1234")!;
    expect(alice).toBeDefined();
    expect(alice.signals.fileOverlaps.length).toBeGreaterThan(0);

    // Bob's commit should not
    const bob = commitSignals.find(c => c.sha === "def5678")!;
    expect(bob).toBeDefined();
    expect(bob.signals.fileOverlaps.length).toBe(0);
    expect(bob.signals.isConfigOnly).toBeTrue();

    // Step 4: Report
    const report: TriageReport = {
      repo: "example/repo",
      runId: "12345",
      classification: "code-break",
      confidence: "high",
      summary: "TypeError in pipeline.py:87 caused by chunking refactor",
      failedJobs: [{ name: "Tests", exitCode: 1 }],
      errors: [{ message: "TypeError: 'NoneType' object is not callable" }],
      suspects: [{
        sha: "abc1234",
        author: "alice",
        message: "refactor pipeline chunking logic",
        reason: "Changed pipeline.py which appears in stack trace",
      }],
      suggestedAction: "Check chunker initialization in pipeline constructor",
    };

    const markdown = formatReport(report);
    expect(markdown).toContain("alice");
    expect(markdown).toContain("abc1234");
    expect(markdown).toContain("Suspects");

    // Step 5: PostHog event for code-break includes culprit info
    const payload = buildCapturePayload({
      repo: "example/repo",
      runId: "12345",
      jobName: "Tests",
      classification: "code-break",
      confidence: "high",
      culpritSha: "abc1234",
      culpritAuthor: "alice",
      errorSignatures: structure.errors.map(e => createErrorSignature(e.message)),
      durationMs: 800,
    }, "phc_test");

    const body = JSON.parse(payload.body);
    expect(body.event).toBe("ci-failure-analysis");
    expect(body.properties.classification).toBe("code-break");
    expect(body.properties.culprit_sha).toBe("abc1234");
    expect(body.properties.culprit_author).toBe("alice");
  });
});
