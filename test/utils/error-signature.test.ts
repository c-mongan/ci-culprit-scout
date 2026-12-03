import { describe, it, expect } from "bun:test";
import {
  createErrorSignature,
  normalizeError,
} from "../../src/utils/error-signature";

describe("Error Signature", () => {
  describe("normalizeError", () => {
    it("strips timestamps", () => {
      const normalized = normalizeError(
        "2026-03-19T14:02:13Z TypeError: Cannot read properties"
      );
      expect(normalized).not.toContain("2026-03-19");
      expect(normalized).toContain("TypeError: Cannot read properties");
    });

    it("strips line numbers from file paths", () => {
      const normalized = normalizeError(
        "at Object.<anonymous> (/app/src/index.ts:42:13)"
      );
      expect(normalized).not.toContain("42:13");
      expect(normalized).toContain("/app/src/index.ts");
    });

    it("strips hex addresses", () => {
      const normalized = normalizeError(
        "Segfault at 0x7fff5fbff8a0 in module"
      );
      expect(normalized).not.toContain("0x7fff5fbff8a0");
    });

    it("strips UUIDs", () => {
      const normalized = normalizeError(
        "Error processing request 550e8400-e29b-41d4-a716-446655440000"
      );
      expect(normalized).not.toContain("550e8400-e29b-41d4-a716-446655440000");
    });

    it("strips run IDs and numeric identifiers", () => {
      const normalized = normalizeError(
        "Run 23298647653 failed in job backend-test"
      );
      expect(normalized).not.toContain("23298647653");
    });
  });

  describe("createErrorSignature", () => {
    it("returns a consistent hash for the same error", () => {
      const sig1 = createErrorSignature(
        "TypeError: Cannot read properties of undefined (reading 'map')"
      );
      const sig2 = createErrorSignature(
        "TypeError: Cannot read properties of undefined (reading 'map')"
      );
      expect(sig1).toBe(sig2);
    });

    it("returns the same hash regardless of timestamps", () => {
      const sig1 = createErrorSignature(
        "2026-03-19T14:02:13Z TypeError: Cannot read properties"
      );
      const sig2 = createErrorSignature(
        "2026-03-20T09:15:00Z TypeError: Cannot read properties"
      );
      expect(sig1).toBe(sig2);
    });

    it("returns different hashes for different errors", () => {
      const sig1 = createErrorSignature(
        "TypeError: Cannot read properties of undefined"
      );
      const sig2 = createErrorSignature(
        "ReferenceError: foo is not defined"
      );
      expect(sig1).not.toBe(sig2);
    });

    it("returns a hex string", () => {
      const sig = createErrorSignature("some error");
      expect(sig).toMatch(/^[a-f0-9]+$/);
    });
  });
});
