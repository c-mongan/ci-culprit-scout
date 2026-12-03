import { describe, it, expect } from "bun:test";
import { analyzeDiffRelevance, type DiffAwareSignal } from "../../src/extractors/commit-signals";

describe("analyzeDiffRelevance", () => {
  it("returns STRONG_MATCH when error file was changed in commit", () => {
    const result = analyzeDiffRelevance(
      ["backend/pipeline.py"],
      ["backend/pipeline.py"]
    );

    expect(result.signal).toBe("STRONG_MATCH");
    expect(result.overlappingFiles).toContain("backend/pipeline.py");
    expect(result.overlapRatio).toBe(1.0);
    expect(result.likelyRelated).toBeTrue();
  });

  it("returns DIRECTORY_MATCH when error file shares directory with changed file", () => {
    const result = analyzeDiffRelevance(
      ["backend/pipeline.py"],
      ["backend/utils.py"]
    );

    expect(result.signal).toBe("DIRECTORY_MATCH");
    expect(result.overlappingFiles).toHaveLength(0);
    expect(result.nearMissDirectories).toContain("backend");
    expect(result.likelyRelated).toBeTrue();
  });

  it("returns NO_MATCH when error files and changed files have no overlap", () => {
    const result = analyzeDiffRelevance(
      ["tests/api/test_chat.py"],
      ["frontend/Button.tsx"]
    );

    expect(result.signal).toBe("NO_MATCH");
    expect(result.overlappingFiles).toHaveLength(0);
    expect(result.nearMissDirectories).toHaveLength(0);
    expect(result.overlapRatio).toBe(0);
    expect(result.likelyRelated).toBeFalse();
  });

  it("returns STRONG_MATCH when multiple error files have partial overlap", () => {
    const result = analyzeDiffRelevance(
      ["backend/pipeline.py", "tests/api/test_chat.py", "backend/models.py"],
      ["backend/pipeline.py", "frontend/styles.css"]
    );

    expect(result.signal).toBe("STRONG_MATCH");
    expect(result.overlappingFiles).toContain("backend/pipeline.py");
    expect(result.likelyRelated).toBeTrue();
    // overlapRatio = 1 overlapping / 3 error files = ~0.333
    expect(result.overlapRatio).toBeCloseTo(1 / 3, 2);
  });

  it("returns DIRECTORY_MATCH for nested directory match", () => {
    const result = analyzeDiffRelevance(
      ["src/api/v2/handlers.ts"],
      ["src/api/v2/routes.ts"]
    );

    expect(result.signal).toBe("DIRECTORY_MATCH");
    expect(result.nearMissDirectories).toContain("src/api/v2");
    expect(result.likelyRelated).toBeTrue();
  });

  it("returns INSUFFICIENT_DATA when error files list is empty", () => {
    const result = analyzeDiffRelevance(
      [],
      ["backend/pipeline.py"]
    );

    expect(result.signal).toBe("INSUFFICIENT_DATA");
    expect(result.errorFiles).toHaveLength(0);
    expect(result.likelyRelated).toBeFalse();
  });

  it("returns INSUFFICIENT_DATA when changed files list is empty", () => {
    const result = analyzeDiffRelevance(
      ["backend/pipeline.py"],
      []
    );

    expect(result.signal).toBe("INSUFFICIENT_DATA");
    expect(result.changedFiles).toHaveLength(0);
    expect(result.likelyRelated).toBeFalse();
  });

  it("returns NO_MATCH with overlapRatio 0 when roots differ entirely", () => {
    const result = analyzeDiffRelevance(
      ["backend/core/pipeline.py", "backend/core/models.py"],
      ["docs/setup.md", "docs/architecture.md"]
    );

    expect(result.signal).toBe("NO_MATCH");
    expect(result.overlapRatio).toBe(0);
    expect(result.overlappingFiles).toHaveLength(0);
    expect(result.nearMissDirectories).toHaveLength(0);
    expect(result.likelyRelated).toBeFalse();
  });
});
