import { describe, it, expect } from "bun:test";
import { extractLogStructure } from "../../src/extractors/log-structure";
import { extractInfraSignals } from "../../src/extractors/infra-signals";
import { extractCommitSignals, type CommitInput } from "../../src/extractors/commit-signals";

// Load real fixtures
const markupsafeLog = await Bun.file("test/fixtures/logs/log-job-67751717878.txt").text();
const lintLog = await Bun.file("test/fixtures/logs/log-job-67734795244.txt").text();
const pymupdfLog = await Bun.file("test/fixtures/logs/log-job-67753088432.txt").text();

describe("Full pipeline — real CI fixtures", () => {
  describe("markupsafe wheel failure", () => {
    it("extracts step structure showing dependency install failed", () => {
      const structure = extractLogStructure(markupsafeLog);
      expect(structure.failedSteps.length).toBeGreaterThan(0);
      const failedStep = structure.failedSteps[0]!;
      expect(failedStep.output).toContain("markupsafe");
    });

    it("infra signals return no core matches for dependency errors (LLM classifies these)", () => {
      const structure = extractLogStructure(markupsafeLog);
      const errors = structure.errors.map((e) => e.message);
      const signals = extractInfraSignals(errors);
      // Dependency/platform errors are now soft signals handled by the LLM
      // The script correctly returns them as unmatched for LLM reasoning
      expect(signals.unmatched.length).toBeGreaterThan(0);
    });

    it("provides enough context for LLM to classify as infra/dependency", () => {
      const structure = extractLogStructure(markupsafeLog);
      const failedOutput = structure.failedSteps.map((s) => s.output).join("\n");
      // LLM will see these key phrases in the structured data
      expect(failedOutput).toContain("wheel");
      expect(failedOutput).toContain("cp312");
    });
  });

  describe("lint formatter failure", () => {
    it("extracts step showing formatter check failed", () => {
      const structure = extractLogStructure(lintLog);
      expect(structure.failedSteps.length).toBeGreaterThan(0);
    });

    it("step output includes which files need reformatting", () => {
      const structure = extractLogStructure(lintLog);
      const output = structure.failedSteps.map((s) => s.output).join("\n");
      expect(output).toContain("Would reformat");
      expect(output).toContain("auth.py");
    });
  });

  describe("pymupdf platform mismatch", () => {
    it("extracts step structure with platform error", () => {
      const structure = extractLogStructure(pymupdfLog);
      const failedOutput = structure.failedSteps.map((s) => s.output).join("\n");
      expect(failedOutput).toContain("pymupdf");
      expect(failedOutput).toContain("manylinux");
    });
  });

  describe("commit signals for dependency error", () => {
    it("flags dependency-only commits without scoring them", () => {
      const commits: CommitInput[] = [
        {
          sha: "abc123",
          author: "alice",
          message: "add pymupdf dependency",
          files: [{ path: "pyproject.toml", additions: 1, deletions: 0 }],
          timestamp: "2026-03-19T13:50:00Z",
        },
        {
          sha: "def456",
          author: "bob",
          message: "fix typo in readme",
          files: [{ path: "README.md", additions: 1, deletions: 1 }],
          timestamp: "2026-03-19T13:45:00Z",
        },
      ];

      const error = { message: "pymupdf has no wheel", filePaths: [] };
      const signals = extractCommitSignals(commits, error);

      const alice = signals.find((s) => s.sha === "abc123")!;
      expect(alice.signals.isDependencyOnly).toBeTrue();
      expect(alice.signals.touchesDependencyFiles).toBeTrue();
      // No score — LLM decides this is the culprit based on context
      expect(alice).not.toHaveProperty("score");
    });
  });
});
