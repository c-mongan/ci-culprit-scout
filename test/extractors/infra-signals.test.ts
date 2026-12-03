import { describe, it, expect } from "bun:test";
import { extractInfraSignals } from "../../src/extractors/infra-signals";

describe("extractInfraSignals", () => {
  it("returns matches for known infra errors", () => {
    const result = extractInfraSignals([
      "toomanyrequests: rate limit exceeded",
      "ETIMEDOUT connect 104.16.3.35:443",
    ]);
    expect(result.matches.length).toBe(2);
    expect(result.matches[0]!.category).toBe("docker-rate-limit");
    expect(result.matches[1]!.category).toBe("network");
  });

  it("returns unmatched errors with signatures", () => {
    const result = extractInfraSignals([
      "error: Distribution `markupsafe==3.0.3` can't be installed because it doesn't have a wheel",
    ]);
    expect(result.matches.length).toBe(0);
    expect(result.unmatched.length).toBe(1);
    expect(result.unmatched[0]!.signature).toMatch(/^[a-f0-9]+$/);
  });

  it("reports total patterns checked", () => {
    const result = extractInfraSignals(["some error"]);
    expect(result.patternsChecked).toBeGreaterThanOrEqual(20);
  });

  it("includes the original error text in matches", () => {
    const result = extractInfraSignals(["no space left on device"]);
    expect(result.matches[0]!.error).toContain("no space left on device");
  });

  it("preserves full matched and unmatched text for reasoning", () => {
    const matchedError =
      "npm ERR! 503 Service Temporarily Unavailable - GET https://registry.npmjs.org/react " +
      "context ".repeat(40) +
      "tail";
    const unmatchedError =
      "Error: manifest unknown for package @scope/library@2.0.0 " +
      "reasoning ".repeat(40) +
      "tail";

    const result = extractInfraSignals([matchedError, unmatchedError]);

    expect(result.matches[0]!.error).toBe(matchedError);
    expect(result.unmatched[0]!.error).toBe(unmatchedError);
  });

  it("handles mixed infra and non-infra errors", () => {
    const result = extractInfraSignals([
      "Could not resolve host: github.com",
      "TypeError: cannot read property 'map'",
      "runner has received a shutdown signal",
    ]);
    expect(result.matches.length).toBe(2);
    expect(result.unmatched.length).toBe(1);
  });

  it("returns empty results for empty input", () => {
    const result = extractInfraSignals([]);
    expect(result.matches).toEqual([]);
    expect(result.unmatched).toEqual([]);
    expect(result.patternsChecked).toBeGreaterThan(0);
  });

  it("includes category list so LLM knows what was checked", () => {
    const result = extractInfraSignals(["some error"]);
    expect(result.categoriesChecked).toContain("docker-rate-limit");
    expect(result.categoriesChecked).toContain("network");
    expect(result.categoriesChecked).toContain("oom");
    expect(result.categoriesChecked).toContain("registry-outage");
  });
});
