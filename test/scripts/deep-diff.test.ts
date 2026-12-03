import { describe, expect, it } from "bun:test";
import { fetchFileAtSha } from "../../.claude/skills/ci-culprit-scout/scripts/deep-diff";

describe("deep-diff", () => {
  it("returns null for a genuine 404 / not found response", async () => {
    const runGhApi = async () => ({
      stdout: "",
      stderr: "HTTP 404: Not Found",
      exitCode: 1,
    });

    await expect(
      fetchFileAtSha("owner/repo", "missing.txt", "abc1234", runGhApi)
    ).resolves.toBeNull();
  });

  it("surfaces gh auth failures instead of treating them as missing files", async () => {
    const runGhApi = async () => ({
      stdout: "",
      stderr: "HTTP 403: Resource not accessible by integration",
      exitCode: 1,
    });

    await expect(
      fetchFileAtSha("owner/repo", "src/app.ts", "abc1234", runGhApi)
    ).rejects.toMatchObject({
      kind: "auth",
      exitCode: 1,
    });
  });
});
