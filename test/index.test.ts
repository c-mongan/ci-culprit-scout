import { describe, it, expect } from "bun:test";
import {
  extractLogStructure,
  extractInfraSignals,
  extractCommitSignals,
  classifyInfra,
  INFRA_PATTERNS,
  parseErrors,
  normalizeError,
  createErrorSignature,
  normalizeCommitExtractorInput,
  createUnifiedDiff,
  formatReport,
  buildCapturePayload,
  buildLogsPayload,
  analyzeJobHistory,
} from "..";

describe("Public API", () => {
  it("exports all extractors", () => {
    expect(typeof extractLogStructure).toBe("function");
    expect(typeof extractInfraSignals).toBe("function");
    expect(typeof extractCommitSignals).toBe("function");
  });

  it("exports pattern library", () => {
    expect(typeof classifyInfra).toBe("function");
    expect(Array.isArray(INFRA_PATTERNS)).toBeTrue();
  });

  it("exports utilities", () => {
    expect(typeof parseErrors).toBe("function");
    expect(typeof normalizeError).toBe("function");
    expect(typeof createErrorSignature).toBe("function");
    expect(typeof normalizeCommitExtractorInput).toBe("function");
    expect(typeof createUnifiedDiff).toBe("function");
  });

  it("exports report formatter", () => {
    expect(typeof formatReport).toBe("function");
  });

  it("exports PostHog recorder", () => {
    expect(typeof buildCapturePayload).toBe("function");
  });

  it("exports PostHog logs helpers", () => {
    expect(typeof buildLogsPayload).toBe("function");
  });

  it("exports PostHog job history analyzer", () => {
    expect(typeof analyzeJobHistory).toBe("function");
  });

});
