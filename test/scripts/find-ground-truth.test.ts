import { describe, expect, it } from "bun:test";
import {
  parseRevertMessage,
  parseFlakyFixMessage,
  generateCaseId,
  isKnownCase,
  classifyCommits,
  type ProvenCase,
} from "../../.claude/skills/ci-ground-truth/scripts/find-ground-truth";

describe("find-ground-truth", () => {
  function requireFirst<T>(items: T[]): T {
    const item = items[0];
    if (item === undefined) {
      throw new Error("Expected at least one item.");
    }

    return item;
  }

  describe("parseRevertMessage", () => {
    it("parses standard GitHub revert format with PR number", () => {
      const result = parseRevertMessage(
        'Revert "Fix duplicated words in v1 comments (#12865)" (#12889)'
      );
      expect(result).not.toBeNull();
      expect(result!.originalPR).toBe("12865");
      expect(result!.originalTitle).toBe(
        "Fix duplicated words in v1 comments"
      );
    });

    it("parses revert without PR number", () => {
      const result = parseRevertMessage(
        'Revert "fix(compile): use SHT_NOTE to prevent strip from removing deno compiler data"'
      );
      expect(result).not.toBeNull();
      expect(result!.originalPR).toBeUndefined();
      expect(result!.originalTitle).toBe(
        "fix(compile): use SHT_NOTE to prevent strip from removing deno compiler data"
      );
    });

    it("parses revert with only closing PR number (no inner PR)", () => {
      const result = parseRevertMessage(
        'Revert "Load minitest server plugin to run minitest with --bisect option" (#56883)'
      );
      expect(result).not.toBeNull();
      expect(result!.originalTitle).toBe(
        "Load minitest server plugin to run minitest with --bisect option"
      );
    });

    it("parses lowercase revert messages", () => {
      const result = parseRevertMessage(
        'revert "some feature that broke things (#999)"'
      );
      expect(result).not.toBeNull();
      expect(result!.originalPR).toBe("999");
    });

    it("returns null for non-revert messages", () => {
      expect(parseRevertMessage("fix: update dependency version")).toBeNull();
      expect(
        parseRevertMessage("feat: add new feature (#123)")
      ).toBeNull();
      expect(parseRevertMessage("chore: bump version")).toBeNull();
    });

    it("handles revert messages with nested parentheses", () => {
      const result = parseRevertMessage(
        'Revert "refactor(core): move nextTick/immediate queues into core, replace ops with shared buffers (#32440)" (#32462)'
      );
      expect(result).not.toBeNull();
      expect(result!.originalPR).toBe("32440");
      expect(result!.originalTitle).toContain("refactor(core)");
    });
  });

  describe("parseFlakyFixMessage", () => {
    it('detects "fix flaky" pattern', () => {
      const result = parseFlakyFixMessage("Fix flaky date test (#12806)");
      expect(result).not.toBeNull();
      expect(result!.pattern).toBe("fix flaky");
    });

    it('detects "skip flaky" pattern', () => {
      const result = parseFlakyFixMessage(
        "fix: skip flaky test-process-threadCpuUsage-worker-threads on Windows (#32886)"
      );
      expect(result).not.toBeNull();
      expect(result!.pattern).toBe("skip flaky");
    });

    it('detects "disable flaky" pattern', () => {
      const result = parseFlakyFixMessage(
        "chore: disable flaky integration test (#456)"
      );
      expect(result).not.toBeNull();
      expect(result!.pattern).toBe("disable flaky");
    });

    it('detects "skip intermittent" pattern', () => {
      const result = parseFlakyFixMessage(
        "test: skip intermittent timeout test"
      );
      expect(result).not.toBeNull();
      expect(result!.pattern).toBe("skip intermittent");
    });

    it('detects "quarantine" pattern', () => {
      const result = parseFlakyFixMessage(
        "quarantine flaky test_websocket_reconnect"
      );
      expect(result).not.toBeNull();
      expect(result!.pattern).toBe("quarantine");
    });

    it('detects "deflake" pattern', () => {
      const result = parseFlakyFixMessage(
        "deflake test_concurrent_writes (#789)"
      );
      expect(result).not.toBeNull();
      expect(result!.pattern).toBe("deflake");
    });

    it("returns null for unrelated commit messages", () => {
      expect(parseFlakyFixMessage("feat: add new API endpoint")).toBeNull();
      expect(parseFlakyFixMessage("fix: correct off-by-one error")).toBeNull();
      expect(
        parseFlakyFixMessage("docs: update installation guide")
      ).toBeNull();
    });
  });

  describe("generateCaseId", () => {
    it("generates kebab-case ID with repo prefix", () => {
      const id = generateCaseId("pytorch/pytorch", "revert", "Fix Attention Module");
      expect(id).toBe("pytorch-revert-fix-attention-module");
    });

    it("strips special characters", () => {
      const id = generateCaseId(
        "denoland/deno",
        "fix_commit",
        "fix: skip flaky test (#32886)"
      );
      expect(id).toBe("deno-fix-commit-fix-skip-flaky-test-32886");
    });

    it("truncates overly long descriptions", () => {
      const id = generateCaseId(
        "facebook/react",
        "revert",
        "This is a very long commit message that describes what the commit does in great detail and should be truncated"
      );
      // Should be at most ~80 chars
      expect(id.length).toBeLessThanOrEqual(80);
      expect(id).toStartWith("react-revert-");
    });

    it("handles org/repo format correctly (uses repo name only)", () => {
      const id = generateCaseId("rails/rails", "revert", "Load minitest");
      expect(id).toBe("rails-revert-load-minitest");
    });
  });

  describe("isKnownCase", () => {
    const existing = [
      { id: "deno-revert-nexttick" },
      { id: "pydantic-fix-flaky-date" },
      { id: "rails-revert-minitest-bisect" },
    ];

    it("returns true for IDs already in the list", () => {
      expect(isKnownCase("deno-revert-nexttick", existing)).toBe(true);
      expect(isKnownCase("pydantic-fix-flaky-date", existing)).toBe(true);
    });

    it("returns false for new IDs", () => {
      expect(isKnownCase("pytorch-revert-attention", existing)).toBe(false);
      expect(isKnownCase("deno-retry-new-sha", existing)).toBe(false);
    });
  });

  describe("classifyCommits", () => {
    it("classifies revert commits as CODE_BREAK", () => {
      const commits = [
        {
          sha: "abc12345",
          message: 'Revert "Add new parser (#100)" (#101)',
          html_url: "https://github.com/owner/repo/commit/abc12345",
        },
      ];

      const results = classifyCommits("owner/repo", commits, []);
      expect(results).toHaveLength(1);
      const first = requireFirst(results);
      expect(first.proof_type).toBe("revert");
      expect(first.proven_classification).toBe("CODE_BREAK");
      expect(first.confidence).toBe("definitive");
    });

    it("classifies fix-flaky commits as INTERMITTENT", () => {
      const commits = [
        {
          sha: "def67890",
          message: "fix: skip flaky test_websocket (#200)",
          html_url: "https://github.com/owner/repo/commit/def67890",
        },
      ];

      const results = classifyCommits("owner/repo", commits, []);
      expect(results).toHaveLength(1);
      const first = requireFirst(results);
      expect(first.proof_type).toBe("fix_commit");
      expect(first.proven_classification).toBe("INTERMITTENT");
      expect(first.fix_commit).toBe("def67890");
    });

    it("deduplicates against existing cases", () => {
      const commits = [
        {
          sha: "abc12345",
          message: 'Revert "Add new parser (#100)" (#101)',
          html_url: "https://github.com/owner/repo/commit/abc12345",
        },
      ];

      // classifyCommits generates ID from the parsed originalTitle ("Add new parser"),
      // so the generated ID is "repo-revert-add-new-parser"
      const existing = [{ id: "repo-revert-add-new-parser" }];
      const results = classifyCommits("owner/repo", commits, existing);
      expect(results).toHaveLength(0);
    });

    it("skips non-classifiable commits", () => {
      const commits = [
        {
          sha: "aaa11111",
          message: "feat: add new logging module (#300)",
          html_url: "https://github.com/owner/repo/commit/aaa11111",
        },
        {
          sha: "bbb22222",
          message: "docs: update README",
          html_url: "https://github.com/owner/repo/commit/bbb22222",
        },
      ];

      const results = classifyCommits("owner/repo", commits, []);
      expect(results).toHaveLength(0);
    });

    it("handles multiple classifiable commits", () => {
      const commits = [
        {
          sha: "abc12345",
          message: 'Revert "breaking change (#50)" (#51)',
          html_url: "https://github.com/owner/repo/commit/abc12345",
        },
        {
          sha: "def67890",
          message: "deflake test_concurrent_writes (#789)",
          html_url: "https://github.com/owner/repo/commit/def67890",
        },
      ];

      const results = classifyCommits("owner/repo", commits, []);
      expect(results).toHaveLength(2);
      const first = requireFirst(results);
      const second = requireFirst(results.slice(1));
      expect(first.proven_classification).toBe("CODE_BREAK");
      expect(second.proven_classification).toBe("INTERMITTENT");
    });
  });

  describe("output format", () => {
    it("produces cases matching the ProvenCase schema", () => {
      const commits = [
        {
          sha: "abc12345",
          message: 'Revert "Fix attention module (#100)" (#101)',
          html_url: "https://github.com/pytorch/pytorch/commit/abc12345",
        },
      ];

      const results = classifyCommits("pytorch/pytorch", commits, []);
      expect(results).toHaveLength(1);

      const c = requireFirst(results);
      // Check all required fields exist and have the right types
      expect(typeof c.id).toBe("string");
      expect(typeof c.repo).toBe("string");
      expect(["revert", "same_sha_retry", "fix_commit"]).toContain(
        c.proof_type
      );
      expect(["CODE_BREAK", "INTERMITTENT"]).toContain(
        c.proven_classification
      );
      expect(typeof c.evidence).toBe("string");
      expect(["definitive", "high", "medium"]).toContain(c.confidence);
      expect(typeof c.github_url).toBe("string");

      // Verify specific values for revert
      expect(c.repo).toBe("pytorch/pytorch");
      expect(c.proof_type).toBe("revert");
      expect(c.proven_classification).toBe("CODE_BREAK");
      expect(c.revert_commit).toBe("abc12345");
      expect(c.github_url).toBe(
        "https://github.com/pytorch/pytorch/commit/abc12345"
      );
    });

    it("sets failed_run_id to null by default (needs API lookup)", () => {
      const commits = [
        {
          sha: "abc12345",
          message: 'Revert "some feature (#10)" (#11)',
          html_url: "https://github.com/owner/repo/commit/abc12345",
        },
      ];

      const results = classifyCommits("owner/repo", commits, []);
      const first = requireFirst(results);
      expect(first.failed_run_id).toBeNull();
    });
  });
});
