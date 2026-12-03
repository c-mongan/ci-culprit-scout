import { describe, expect, it } from "bun:test";
import {
  buildAutoTriageDecision,
  classifyEnvironment,
} from "../../src/classifiers/auto-triage";

describe("auto-triage classifier", () => {
  it("classifies known infra signals as infra", () => {
    const decision = buildAutoTriageDecision({
      errorMessages: ["toomanyrequests: docker rate limit exceeded"],
      infraMatches: [
        {
          error: "toomanyrequests: docker rate limit exceeded",
          category: "docker-rate-limit",
          confidence: 0.95,
          matchedPattern: "toomanyrequests",
          signature: "sig-1",
        },
      ],
      failedStepCount: 1,
      durationMs: 1000,
      intermittentEvidence: [],
      codeBreakEvidence: [],
      confidenceHint: "insufficient_data",
    });

    expect(decision.classification).toBe("infra");
    expect(decision.confidence).toBe("high");
    expect(decision.infraCategory).toBe("docker-rate-limit");
  });

  it("prefers intermittent when retry proves the same SHA passed later", () => {
    const decision = buildAutoTriageDecision({
      errorMessages: ["ModuleNotFoundError: No module named 'hypothesis'"],
      infraMatches: [],
      failedStepCount: 1,
      durationMs: 1000,
      intermittentEvidence: ["Same SHA passed on retry after a failed attempt."],
      codeBreakEvidence: [],
      confidenceHint: "strongly_intermittent",
      retrySignal: "PROVEN_INTERMITTENT",
    });

    expect(decision.classification).toBe("intermittent");
    expect(decision.confidence).toBe("high");
  });

  it("classifies missing dependencies as environment", () => {
    const decision = buildAutoTriageDecision({
      errorMessages: ["ModuleNotFoundError: No module named 'hypothesis'"],
      infraMatches: [],
      failedStepCount: 1,
      durationMs: 1000,
      intermittentEvidence: [],
      codeBreakEvidence: [],
      confidenceHint: "insufficient_data",
    });

    expect(decision.classification).toBe("environment");
    expect(decision.confidence).toBe("high");
    expect(decision.suggestedAction).toContain("missing dependency");
  });

  it("does not let weak intermittent hints override local-service environment errors", () => {
    const decision = buildAutoTriageDecision({
      errorMessages: ["Error: connect ECONNREFUSED 127.0.0.1:5432"],
      infraMatches: [
        {
          error: "Error: connect ECONNREFUSED 127.0.0.1:5432",
          category: "network",
          confidence: 0.6,
          matchedPattern: "ECONNREFUSED",
          signature: "sig-loopback",
        },
      ],
      failedStepCount: 1,
      durationMs: 1000,
      intermittentEvidence: ["same error appeared before"],
      codeBreakEvidence: [],
      confidenceHint: "lean_intermittent",
    });

    expect(decision.classification).toBe("environment");
    expect(decision.matchedCategories).toContain("local-service");
    expect(decision.matchedCategories).toContain("network");
  });

  it("classifies new unexplained failures as unknown", () => {
    const decision = buildAutoTriageDecision({
      errorMessages: ["TypeError: undefined is not a function"],
      infraMatches: [],
      failedStepCount: 1,
      durationMs: 1000,
      intermittentEvidence: [],
      codeBreakEvidence: ["1 current error signature is new in recent history."],
      confidenceHint: "lean_code_break",
      retrySignal: "PERSISTENT_FAILURE",
    });

    expect(decision.classification).toBe("unknown");
    expect(decision.confidence).toBe("low");
  });
});

describe("classifyEnvironment", () => {
  it("matches formatter failures", () => {
    const matches = classifyEnvironment([
      "black would reformat backend/app.py",
    ]);

    expect(matches[0]?.category).toBe("formatter");
  });
});
