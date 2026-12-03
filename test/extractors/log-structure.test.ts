import { describe, it, expect } from "bun:test";
import { extractLogStructure } from "../../src/extractors/log-structure";

const GITHUB_ACTIONS_LOG = `2026-03-19T13:53:44.3746248Z ##[group]Run cd backend && uv sync --all-extras
2026-03-19T13:53:44.3746601Z [36;1mcd backend && uv sync --all-extras[0m
2026-03-19T13:53:44.3775223Z shell: /usr/bin/bash -e {0}
2026-03-19T13:53:44.4611741Z Using CPython 3.12.13
2026-03-19T13:53:44.4749332Z Resolved 213 packages in 0.80ms
2026-03-19T13:53:44.4779752Z error: Distribution \`markupsafe==3.0.3\` can't be installed because it doesn't have a wheel for the current platform
2026-03-19T13:53:44.4784741Z hint: You're using CPython 3.12, but markupsafe only has wheels for cp314
2026-03-19T13:53:44.4804085Z ##[error]Process completed with exit code 2.`;

const MULTI_STEP_LOG = `2026-03-19T11:51:06.5564568Z ##[group]Run cd backend && ruff check . && ruff format --check .
2026-03-19T11:51:06.7208252Z All checks passed!
2026-03-19T11:51:06.8973208Z Would reformat: app/api/auth.py
2026-03-19T11:51:06.8983454Z Would reformat: tests/core/test_posthog.py
2026-03-19T11:51:06.8986141Z 2 files would be reformatted, 320 files already formatted
2026-03-19T11:51:06.8998327Z ##[error]Process completed with exit code 1.`;

const OFFSET_TIMESTAMP_LOG = `2026-03-19T11:51:06.5564568+01:00 ##[group]Run cd backend && uv run pytest
2026-03-19T11:51:06.7208252+01:00 tests/core/test_pipeline.py::test_ingest FAILED
2026-03-19T11:51:06.8973208+01:00 main.py:42: in test_ingest
2026-03-19T11:51:06.8983454+01:00     result = pipeline.process(doc)
2026-03-19T11:51:06.8998327+01:00 ##[error]Process completed with exit code 1.`;

const ANSI_CONTROL_LOG = `2026-03-19T11:51:06.5564568Z ##[group]Run tests
2026-03-19T11:51:06.7208252Z \u001b[KERROR: boom
2026-03-19T11:51:06.8998327Z ##[error]Process completed with exit code 1.`;

describe("extractLogStructure", () => {
  it("extracts step name from ##[group] markers", () => {
    const result = extractLogStructure(GITHUB_ACTIONS_LOG);
    expect(result.steps.length).toBeGreaterThan(0);
    expect(result.steps.some(s => s.name.includes("uv sync"))).toBeTrue();
  });

  it("detects failed steps from ##[error] markers", () => {
    const result = extractLogStructure(GITHUB_ACTIONS_LOG);
    expect(result.failedSteps.length).toBe(1);
    expect(result.failedSteps[0]!.exitCode).toBe(2);
  });

  it("captures step output without timestamps", () => {
    const result = extractLogStructure(GITHUB_ACTIONS_LOG);
    const failedStep = result.failedSteps[0]!;
    expect(failedStep.output).toContain("markupsafe");
    expect(failedStep.output).not.toMatch(/^\d{4}-\d{2}-\d{2}T/m);
  });

  it("includes error lines from existing parser", () => {
    const result = extractLogStructure(GITHUB_ACTIONS_LOG);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("provides a human-readable summary", () => {
    const result = extractLogStructure(GITHUB_ACTIONS_LOG);
    expect(result.summary).toContain("failed");
  });

  it("reports total raw line count", () => {
    const result = extractLogStructure(GITHUB_ACTIONS_LOG);
    expect(result.rawLineCount).toBe(GITHUB_ACTIONS_LOG.split("\n").length);
  });

  it("handles multi-command steps with mixed pass/fail", () => {
    const result = extractLogStructure(MULTI_STEP_LOG);
    expect(result.failedSteps.length).toBe(1);
    // The output should include formatter output so LLM can see what happened
    expect(result.failedSteps[0]!.output).toContain("Would reformat");
  });

  it("strips offset timestamps from failed step output", () => {
    const result = extractLogStructure(OFFSET_TIMESTAMP_LOG);
    expect(result.failedSteps.length).toBe(1);
    const output = result.failedSteps[0]!.output;
    expect(output).toContain("test_ingest FAILED");
    expect(output).toContain("main.py:42");
    expect(output).not.toMatch(/^\d{4}-\d{2}-\d{2}T.*\+\d{2}:\d{2}/m);
  });

  it("strips non-color ANSI control sequences from failed step output", () => {
    const result = extractLogStructure(ANSI_CONTROL_LOG);
    const output = result.failedSteps[0]!.output;
    expect(output).toContain("ERROR: boom");
    expect(output).not.toContain("\u001b[K");
  });
});
