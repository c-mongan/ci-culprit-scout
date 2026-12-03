import { describe, expect, it } from "bun:test";
import { normalizeCommitExtractorInput } from "../../src/utils/commit-extractor-input";

describe("normalizeCommitExtractorInput", () => {
  it("preserves already-structured commit input", () => {
    const input = {
      commits: [
        {
          sha: "abc1234",
          author: "alice",
          message: "fix pipeline",
          timestamp: "2026-03-19T13:50:00Z",
          files: [{ path: "backend/core/pipeline.py", additions: 5, deletions: 2 }],
        },
      ],
      error: { message: "TypeError", filePaths: ["backend/core/pipeline.py"] },
    };

    const normalized = normalizeCommitExtractorInput(input);

    expect(normalized.commits).toHaveLength(1);
    expect(normalized.commits[0]?.files[0]?.path).toBe("backend/core/pipeline.py");
  });

  it("enriches raw GitHub compare commits with commitFilesBySha", () => {
    const input = {
      commits: [
        {
          sha: "abc1234deadbeef",
          commit: {
            author: { name: "alice", date: "2026-03-19T13:50:00Z" },
            message: "fix pipeline\n\nmore details",
          },
        },
      ],
      commitFilesBySha: {
        abc1234deadbeef: [
          { filename: "backend/core/pipeline.py", additions: 5, deletions: 2 },
          { filename: "tests/core/test_pipeline.py", additions: 1, deletions: 0 },
        ],
      },
      error: { message: "TypeError", filePaths: ["backend/core/pipeline.py"] },
    };

    const normalized = normalizeCommitExtractorInput(input);

    expect(normalized.commits).toHaveLength(1);
    expect(normalized.commits[0]?.author).toBe("alice");
    expect(normalized.commits[0]?.message).toBe("fix pipeline");
    expect(normalized.commits[0]?.files).toHaveLength(2);
    expect(normalized.commits[0]?.files[1]?.path).toBe("tests/core/test_pipeline.py");
  });

  it("rejects raw compare payloads that only have aggregate top-level files", () => {
    const input = {
      commits: [
        {
          sha: "abc1234deadbeef",
          commit: {
            author: { name: "alice", date: "2026-03-19T13:50:00Z" },
            message: "fix pipeline",
          },
        },
      ],
      files: [{ filename: "backend/core/pipeline.py", additions: 5, deletions: 2 }],
      error: { message: "TypeError", filePaths: ["backend/core/pipeline.py"] },
    };

    expect(() => normalizeCommitExtractorInput(input)).toThrow(
      /aggregate across the whole compare range/i
    );
  });

  it("rejects invalid commit timestamps", () => {
    const input = {
      commits: [
        {
          sha: "badtime1",
          commit: {
            author: { name: "alice", date: "not-a-timestamp" },
            message: "fix pipeline",
          },
        },
      ],
      commitFilesBySha: {
        badtime1: [
          { filename: "backend/core/pipeline.py", additions: 5, deletions: 2 },
        ],
      },
      error: { message: "TypeError", filePaths: ["backend/core/pipeline.py"] },
    };

    expect(() => normalizeCommitExtractorInput(input)).toThrow(/valid timestamp/i);
  });
});
