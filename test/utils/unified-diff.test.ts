import { describe, expect, it } from "bun:test";
import { createUnifiedDiff } from "../../src/utils/unified-diff";

describe("createUnifiedDiff", () => {
  it("returns no patch for identical content", () => {
    const diff = createUnifiedDiff("a\nb\nc\n", "a\nb\nc\n", {
      baseLabel: "before.txt",
      headLabel: "after.txt",
    });

    expect(diff.patch).toBe("");
    expect(diff.addedLines).toBe(0);
    expect(diff.removedLines).toBe(0);
  });

  it("detects reordered lines as a real diff", () => {
    const diff = createUnifiedDiff("a\nb\nc\n", "c\nb\na\n", {
      baseLabel: "before.txt",
      headLabel: "after.txt",
    });

    expect(diff.patch).toContain("@@");
    expect(diff.addedLines).toBeGreaterThan(0);
    expect(diff.removedLines).toBeGreaterThan(0);
  });

  it("sanitizes traversal labels instead of exposing ../ segments", () => {
    const diff = createUnifiedDiff("a\n", "b\n", {
      baseLabel: "../outside/base.txt",
      headLabel: "..\\outside\\head.txt",
    });

    expect(diff.patch).not.toContain("../");
    expect(diff.patch).not.toContain("..\\");
    expect(diff.patch).toContain("--- a/base.txt");
    expect(diff.patch).toContain("+++ b/head.txt");
  });
});
