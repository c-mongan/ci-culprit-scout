import { describe, it, expect } from "bun:test";
import { extractCommitSignals, type CommitInput, type ErrorInput } from "../../src/extractors/commit-signals";

const errorInfo: ErrorInput = {
  message: "TypeError: 'NoneType' object is not callable",
  filePaths: ["backend/core/pipeline.py", "tests/core/test_pipeline.py"],
};

const commits: CommitInput[] = [
  {
    sha: "abc1234",
    author: "alice",
    message: "refactor pipeline chunking logic",
    files: [
      { path: "backend/core/pipeline.py", additions: 45, deletions: 12 },
      { path: "backend/core/chunker.py", additions: 20, deletions: 5 },
    ],
    timestamp: "2026-03-19T13:50:00Z",
  },
  {
    sha: "def5678",
    author: "bob",
    message: "update README and docs",
    files: [
      { path: "README.md", additions: 10, deletions: 2 },
      { path: "docs/setup.md", additions: 5, deletions: 0 },
    ],
    timestamp: "2026-03-19T13:45:00Z",
  },
  {
    sha: "jkl3456",
    author: "dave",
    message: "bump markupsafe to 3.0.3",
    files: [
      { path: "requirements.txt", additions: 3, deletions: 3 },
      { path: "pyproject.toml", additions: 2, deletions: 2 },
    ],
    timestamp: "2026-03-19T13:35:00Z",
  },
];

describe("extractCommitSignals", () => {
  it("detects file overlaps between commit and error trace", () => {
    const results = extractCommitSignals(commits, errorInfo);
    const alice = results.find((r) => r.sha === "abc1234")!;
    expect(alice.signals.fileOverlaps.length).toBeGreaterThan(0);
    expect(alice.signals.fileOverlaps[0]!.commitFile).toBe("backend/core/pipeline.py");
  });

  it("categorizes changed files", () => {
    const results = extractCommitSignals(commits, errorInfo);
    const bob = results.find((r) => r.sha === "def5678")!;
    expect(bob.signals.changedFileCategories.docs.length).toBeGreaterThan(0);
  });

  it("flags dependency-only commits", () => {
    const results = extractCommitSignals(commits, errorInfo);
    const dave = results.find((r) => r.sha === "jkl3456")!;
    expect(dave.signals.isDependencyOnly).toBeTrue();
    expect(dave.signals.touchesDependencyFiles).toBeTrue();
  });

  it("treats bun.lock as a dependency file", () => {
    const bunLockCommit: CommitInput[] = [
      {
        sha: "bun1234",
        author: "eve",
        message: "update bun lockfile",
        files: [{ path: "bun.lock", additions: 1, deletions: 1 }],
        timestamp: "2026-03-19T13:40:00Z",
      },
    ];

    const results = extractCommitSignals(bunLockCommit, errorInfo);
    const commit = results[0]!;
    expect(commit.signals.changedFileCategories.dependency).toContain("bun.lock");
    expect(commit.signals.touchesDependencyFiles).toBeTrue();
    expect(commit.signals.isDependencyOnly).toBeTrue();
  });

  it("reports total lines changed", () => {
    const results = extractCommitSignals(commits, errorInfo);
    const alice = results.find((r) => r.sha === "abc1234")!;
    expect(alice.signals.totalLinesChanged).toBe(82); // 45+12+20+5
  });

  it("includes recency rank (0 = most recent)", () => {
    const results = extractCommitSignals(commits, errorInfo);
    const alice = results.find((r) => r.sha === "abc1234")!;
    const dave = results.find((r) => r.sha === "jkl3456")!;
    expect(alice.signals.recencyRank).toBe(0);
    expect(dave.signals.recencyRank).toBe(2);
  });

  it("includes commit count for context", () => {
    const results = extractCommitSignals(commits, errorInfo);
    expect(results[0]!.signals.commitCount).toBe(3);
  });

  it("does NOT include any score or ranking", () => {
    const results = extractCommitSignals(commits, errorInfo);
    for (const r of results) {
      expect(r).not.toHaveProperty("score");
      expect(r).not.toHaveProperty("rank");
    }
  });

  it("returns results in chronological order (newest first)", () => {
    const results = extractCommitSignals(commits, errorInfo);
    expect(results[0]!.sha).toBe("abc1234"); // newest
    expect(results[2]!.sha).toBe("jkl3456"); // oldest
  });

  it("does NOT match files that merely share a suffix without path boundary (Bug #4)", () => {
    // "utils.py" should NOT match "test_utils.py" — no path separator boundary
    const commitsWithSuffix: CommitInput[] = [
      {
        sha: "suffix1",
        author: "eve",
        message: "update test utils",
        files: [
          { path: "frontend/test_utils.py", additions: 5, deletions: 2 },
          { path: "backend/db_utils.py", additions: 3, deletions: 1 },
        ],
        timestamp: "2026-03-19T13:55:00Z",
      },
    ];
    const errorWithShortName: ErrorInput = {
      message: "ImportError: cannot import from utils",
      filePaths: ["utils.py"],
    };
    const results = extractCommitSignals(commitsWithSuffix, errorWithShortName);
    expect(results[0]!.signals.fileOverlaps).toHaveLength(0);
  });

  it("DOES match files with a proper path boundary", () => {
    // "core/utils.py" should match "backend/core/utils.py"
    const commitsWithPath: CommitInput[] = [
      {
        sha: "path1",
        author: "eve",
        message: "fix utils",
        files: [
          { path: "backend/core/utils.py", additions: 5, deletions: 2 },
        ],
        timestamp: "2026-03-19T13:55:00Z",
      },
    ];
    const errorWithSubpath: ErrorInput = {
      message: "ImportError in core/utils.py",
      filePaths: ["core/utils.py"],
    };
    const results = extractCommitSignals(commitsWithPath, errorWithSubpath);
    expect(results[0]!.signals.fileOverlaps).toHaveLength(1);
  });

  it("does not classify contest/specification paths as tests and treats GitHub workflows as config", () => {
    const commitsWithFalsePositives: CommitInput[] = [
      {
        sha: "cat1",
        author: "eve",
        message: "touch contest and workflow files",
        files: [
          { path: "contest/index.ts", additions: 1, deletions: 0 },
          { path: "specification/overview.md", additions: 2, deletions: 1 },
          { path: ".github/workflows/ci.yml", additions: 3, deletions: 0 },
        ],
        timestamp: "2026-03-19T13:55:00Z",
      },
    ];

    const results = extractCommitSignals(commitsWithFalsePositives, errorInfo);
    const commit = results[0]!;

    expect(commit.signals.changedFileCategories.test).toHaveLength(0);
    expect(commit.signals.changedFileCategories.config).toContain(".github/workflows/ci.yml");
    expect(commit.signals.changedFileCategories.source).toContain("contest/index.ts");
    expect(commit.signals.changedFileCategories.source).toContain("specification/overview.md");
  });

  it("normalizes Windows path separators when checking overlaps", () => {
    const windowsPathCommit: CommitInput[] = [
      {
        sha: "win1",
        author: "eve",
        message: "fix utils",
        files: [
          { path: "backend\\core\\utils.py", additions: 5, deletions: 2 },
        ],
        timestamp: "2026-03-19T13:55:00Z",
      },
    ];
    const windowsError: ErrorInput = {
      message: "ImportError in backend/core/utils.py",
      filePaths: ["backend/core/utils.py"],
    };

    const results = extractCommitSignals(windowsPathCommit, windowsError);
    expect(results[0]!.signals.fileOverlaps).toHaveLength(1);
  });

  it("rejects invalid timestamps", () => {
    const invalidTimestampCommit: CommitInput[] = [
      {
        sha: "badtime1",
        author: "eve",
        message: "broken clock",
        files: [{ path: "backend/core/utils.py", additions: 1, deletions: 0 }],
        timestamp: "not-a-timestamp",
      },
    ];

    expect(() => extractCommitSignals(invalidTimestampCommit, errorInfo)).toThrow(
      /valid timestamp/i
    );
  });
});
