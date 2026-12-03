import { describe, expect, it } from "bun:test";

describe("extract-commit-data script", () => {
  it("returns a machine-readable error for raw compare payloads without per-commit files", async () => {
    const proc = Bun.spawn(
      ["bun", "run", ".claude/skills/ci-culprit-scout/scripts/extract-commit-data.ts"],
      {
        cwd: process.cwd(),
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      }
    );

    const input = JSON.stringify({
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
    });

    proc.stdin.write(input);
    proc.stdin.end();

    const stderr = await new Response(proc.stderr).text();
    const exitCode = await proc.exited;

    expect(exitCode).toBe(1);
    const payload = JSON.parse(stderr.trim());
    expect(payload.error).toContain("aggregate across the whole compare range");
    expect(payload.hint).toContain("commitFilesBySha");
  });
});
