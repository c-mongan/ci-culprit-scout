import { describe, it, expect } from "bun:test";
import {
  createErrorSignature,
  matchErrorSignatures,
  matchErrorSignaturesFromHistory,
  type ErrorHistoryMatch,
} from "../../src/utils/error-signature";

describe("matchErrorSignatures", () => {
  function requireFirst<T>(items: T[]): T {
    const item = items[0];
    if (item === undefined) {
      throw new Error("Expected at least one item.");
    }

    return item;
  }

  it("same error across commits → recurring", () => {
    const currentErrors = ["TypeError: 'NoneType' object is not callable"];
    const historicalErrors = [
      { commitSha: "abc1234", errors: ["TypeError: 'NoneType' object is not callable"] },
      { commitSha: "def5678", errors: ["TypeError: 'NoneType' object is not callable"] },
      { commitSha: "ghi9012", errors: ["TypeError: 'NoneType' object is not callable"] },
    ];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(1);
    const first = requireFirst(results);
    expect(first.isRecurring).toBe(true);
    expect(first.matchCount).toBe(3);
    expect(first.commitShas).toEqual(["abc1234", "def5678", "ghi9012"]);
  });

  it("new error never seen before → not recurring", () => {
    const currentErrors = ["KeyError: 'missing_field'"];
    const historicalErrors = [
      { commitSha: "abc1234", errors: ["TypeError: 'NoneType' object is not callable"] },
      { commitSha: "def5678", errors: ["ImportError: No module named 'foo'"] },
    ];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(1);
    const first = requireFirst(results);
    expect(first.isRecurring).toBe(false);
    expect(first.matchCount).toBe(0);
    expect(first.commitShas).toEqual([]);
  });

  it("mixed: some recurring, some new", () => {
    const currentErrors = [
      "TypeError: 'NoneType' object is not callable",
      "KeyError: 'missing_field'",
    ];
    const historicalErrors = [
      { commitSha: "abc1234", errors: ["TypeError: 'NoneType' object is not callable"] },
      { commitSha: "def5678", errors: ["TypeError: 'NoneType' object is not callable"] },
    ];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(2);

    const recurring = results.find((r) => r.isRecurring);
    const newError = results.find((r) => !r.isRecurring);

    expect(recurring).toBeDefined();
    expect(recurring!.matchCount).toBe(2);
    expect(recurring!.normalizedError).toContain("TypeError");

    expect(newError).toBeDefined();
    expect(newError!.matchCount).toBe(0);
    expect(newError!.normalizedError).toContain("KeyError");
  });

  it("signature normalization works across line number variations", () => {
    // normalizeError strips `:line:col` format (e.g., foo.py:42:13 → foo.py)
    const currentErrors = ["TypeError at foo.py:42:13"];
    const historicalErrors = [
      { commitSha: "abc1234", errors: ["TypeError at foo.py:87:1"] },
      { commitSha: "def5678", errors: ["TypeError at foo.py:123:5"] },
    ];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(1);
    // After normalization, line numbers are stripped so these should match
    const first = requireFirst(results);
    expect(first.isRecurring).toBe(true);
    expect(first.matchCount).toBe(2);
  });

  it("different error types should NOT match", () => {
    const currentErrors = ["TypeError at foo.py"];
    const historicalErrors = [
      { commitSha: "abc1234", errors: ["ValueError at foo.py"] },
      { commitSha: "def5678", errors: ["ValueError at foo.py"] },
    ];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(1);
    const first = requireFirst(results);
    expect(first.isRecurring).toBe(false);
    expect(first.matchCount).toBe(0);
  });

  it("empty history → all errors are new", () => {
    const currentErrors = [
      "TypeError: something broke",
      "KeyError: 'missing'",
    ];
    const historicalErrors: { commitSha: string; errors: string[] }[] = [];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(2);
    expect(results.every((r) => !r.isRecurring)).toBe(true);
    expect(results.every((r) => r.matchCount === 0)).toBe(true);
  });

  it("same error on same commit doesn't count as recurring (not cross-commit)", () => {
    const currentErrors = ["TypeError: 'NoneType' object is not callable"];
    const historicalErrors = [
      {
        commitSha: "abc1234",
        errors: [
          "TypeError: 'NoneType' object is not callable",
          "TypeError: 'NoneType' object is not callable",
          "TypeError: 'NoneType' object is not callable",
        ],
      },
    ];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(1);
    // Only 1 unique commit, so not cross-commit recurring
    const first = requireFirst(results);
    expect(first.isRecurring).toBe(false);
    expect(first.matchCount).toBe(1);
    expect(first.commitShas).toEqual(["abc1234"]);
  });

  it("deduplicates commit SHAs when same error appears multiple times in one commit", () => {
    const currentErrors = ["TypeError: 'NoneType' object is not callable"];
    const historicalErrors = [
      {
        commitSha: "abc1234",
        errors: [
          "TypeError: 'NoneType' object is not callable",
          "TypeError: 'NoneType' object is not callable",
        ],
      },
      {
        commitSha: "def5678",
        errors: ["TypeError: 'NoneType' object is not callable"],
      },
    ];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(1);
    const first = requireFirst(results);
    expect(first.isRecurring).toBe(true);
    // Should have 2 unique commits, not 3 entries
    expect(first.commitShas).toEqual(["abc1234", "def5678"]);
    expect(first.matchCount).toBe(2);
  });

  it("returns correct signature and normalizedError fields", () => {
    const currentErrors = ["2026-03-19T14:02:13Z TypeError: Cannot read properties"];
    const historicalErrors: { commitSha: string; errors: string[] }[] = [];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(1);
    // signature should be a hex hash
    const first = requireFirst(results);
    expect(first.signature).toMatch(/^[a-f0-9]+$/);
    // normalizedError should have the timestamp stripped
    expect(first.normalizedError).not.toContain("2026-03-19");
    expect(first.normalizedError).toContain("TypeError: Cannot read properties");
  });

  it("handles empty currentErrors gracefully", () => {
    const results = matchErrorSignatures([], [
      { commitSha: "abc", errors: ["TypeError: something"] },
    ]);
    expect(results).toHaveLength(0);
  });

  it("handles timestamp variations across runs", () => {
    const currentErrors = ["2026-03-22T10:00:00Z Error: connection refused"];
    const historicalErrors = [
      { commitSha: "abc", errors: ["2026-03-21T09:00:00Z Error: connection refused"] },
      { commitSha: "def", errors: ["2026-03-20T08:00:00Z Error: connection refused"] },
    ];

    const results = matchErrorSignatures(currentErrors, historicalErrors);
    expect(results).toHaveLength(1);
    const first = requireFirst(results);
    expect(first.isRecurring).toBe(true);
    expect(first.matchCount).toBe(2);
  });

  it("matches current errors against historical signature-only data", () => {
    const currentErrors = ["TypeError: 'NoneType' object is not callable"];
    const signature = createErrorSignature(currentErrors[0]!);
    const historicalEntries = [
      {
        commitSha: "abc1234",
        errorSignatures: [signature],
      },
      {
        commitSha: "def5678",
        errorSignatures: [signature],
      },
    ];

    const results = matchErrorSignaturesFromHistory(currentErrors, historicalEntries);
    expect(results).toHaveLength(1);
    const first = requireFirst(results);
    expect(first.isRecurring).toBe(true);
    expect(first.matchCount).toBe(2);
    expect(first.commitShas).toEqual(["abc1234", "def5678"]);
  });
});
