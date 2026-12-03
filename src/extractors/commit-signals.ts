export interface FileChange {
  path: string;
  additions: number;
  deletions: number;
}

export interface CommitInput {
  sha: string;
  author: string;
  message: string;
  files: FileChange[];
  timestamp: string;
}

export interface ErrorInput {
  message: string;
  filePaths: string[];
}

export interface CommitSignalData {
  sha: string;
  author: string;
  message: string;
  timestamp: string;
  signals: {
    fileOverlaps: { commitFile: string; errorFile: string }[];
    changedFileCategories: {
      source: string[];
      test: string[];
      config: string[];
      dependency: string[];
      docs: string[];
    };
    totalLinesChanged: number;
    touchesDependencyFiles: boolean;
    touchesTestFiles: boolean;
    isConfigOnly: boolean;
    isDependencyOnly: boolean;
    recencyRank: number;
    commitCount: number;
  };
}

const DEPENDENCY_FILES = new Set([
  "package.json", "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb",
  "requirements.txt", "poetry.lock", "pyproject.toml",
  "go.sum", "go.mod", "Cargo.lock", "Gemfile.lock", "pnpm-lock.yaml",
]);

const CONFIG_EXTENSIONS = new Set([".yml", ".yaml", ".json", ".toml", ".cfg", ".ini", ".env"]);
const DOCS_DIRS = ["docs/", "doc/"];
const TEST_DIRS = new Set(["test", "tests", "spec", "specs", "__tests__", "__test__"]);

function categorizeFile(path: string): "source" | "test" | "config" | "dependency" | "docs" {
  const normalizedPath = normalizePath(path);
  const name = normalizedPath.split("/").pop()?.toLowerCase() ?? "";
  const lowerPath = normalizedPath.toLowerCase();
  const pathSegments = lowerPath.split("/").filter(Boolean);

  if (DEPENDENCY_FILES.has(name)) return "dependency";
  if (lowerPath.startsWith(".github/")) return "config";
  if (DOCS_DIRS.some((d) => lowerPath.startsWith(d))) return "docs";
  if (lowerPath === "readme.md" || lowerPath === "changelog.md") return "docs";
  if (isTestPath(pathSegments, name)) return "test";

  const ext = "." + name.split(".").pop();
  if (!lowerPath.includes("/") && CONFIG_EXTENSIONS.has(ext)) return "config";

  return "source";
}

function filesOverlap(commitFile: string, errorFile: string): boolean {
  const normalizedCommitFile = normalizePath(commitFile).toLowerCase();
  const normalizedErrorFile = normalizePath(errorFile).toLowerCase();

  if (normalizedCommitFile === normalizedErrorFile) return true;
  return (
    normalizedCommitFile.endsWith(`/${normalizedErrorFile}`) ||
    normalizedErrorFile.endsWith(`/${normalizedCommitFile}`)
  );
}

export function extractCommitSignals(
  commits: CommitInput[],
  errorInfo: ErrorInput
): CommitSignalData[] {
  for (const commit of commits) {
    if (!isValidTimestamp(commit.timestamp)) {
      throw new Error(`Commit ${commit.sha} must include a valid timestamp.`);
    }
  }

  const sorted = [...commits].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  return sorted.map((commit, index) => {
    const fileOverlaps: { commitFile: string; errorFile: string }[] = [];
    const categories: CommitSignalData["signals"]["changedFileCategories"] = {
      source: [], test: [], config: [], dependency: [], docs: [],
    };

    for (const file of commit.files) {
      const cat = categorizeFile(file.path);
      categories[cat].push(file.path);

      for (const errorFile of errorInfo.filePaths) {
        if (filesOverlap(file.path, errorFile)) {
          fileOverlaps.push({ commitFile: file.path, errorFile });
        }
      }
    }

    const totalLinesChanged = commit.files.reduce(
      (sum, f) => sum + f.additions + f.deletions, 0
    );

    const allFiles = commit.files.map((f) => categorizeFile(f.path));

    return {
      sha: commit.sha,
      author: commit.author,
      message: commit.message,
      timestamp: commit.timestamp,
      signals: {
        fileOverlaps,
        changedFileCategories: categories,
        totalLinesChanged,
        touchesDependencyFiles: allFiles.includes("dependency"),
        touchesTestFiles: allFiles.includes("test"),
        isConfigOnly: commit.files.length > 0 && allFiles.every((c) => c === "config" || c === "docs"),
        isDependencyOnly: commit.files.length > 0 && allFiles.every((c) => c === "dependency"),
        recencyRank: index,
        commitCount: sorted.length,
      },
    };
  });
}

function isTestPath(pathSegments: string[], fileName: string): boolean {
  if (pathSegments.some((segment) => TEST_DIRS.has(segment))) return true;

  const stem = fileName.split(".")[0] ?? fileName;
  if (stem === "test" || stem === "spec") return true;
  if (/^(?:test|spec)(?:[._-]|$)/.test(stem)) return true;
  if (/(?:[._-](?:test|spec))$/.test(stem)) return true;
  if (fileName.includes(".test.") || fileName.includes(".spec.")) return true;
  return false;
}

function normalizePath(path: string): string {
  let normalized = path.replace(/\\/g, "/").replace(/\/+/g, "/");
  while (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  return normalized;
}

function isValidTimestamp(timestamp: string): boolean {
  return !Number.isNaN(new Date(timestamp).getTime());
}

// --- Diff-aware relevance analysis ------------------------------------------

export interface DiffAwareSignal {
  errorFiles: string[];           // files mentioned in errors
  changedFiles: string[];         // files modified in commit
  overlappingFiles: string[];     // intersection
  overlapRatio: number;           // 0.0 (no overlap) to 1.0 (full overlap)
  likelyRelated: boolean;         // true if overlap > 0 or same directory
  nearMissDirectories: string[];  // changed dir matches error dir (not exact file)
  signal: "STRONG_MATCH" | "DIRECTORY_MATCH" | "NO_MATCH" | "INSUFFICIENT_DATA";
}

/**
 * Compare files referenced in error output against files changed in a commit
 * to determine whether the failure is likely related to the code change.
 *
 * Rules:
 * - If either list is empty → INSUFFICIENT_DATA
 * - If ANY error file was changed in the commit → STRONG_MATCH
 * - If an error file shares a directory with a changed file → DIRECTORY_MATCH
 * - Otherwise → NO_MATCH (strong signal for INTERMITTENT)
 */
export function analyzeDiffRelevance(
  errorFilePaths: string[],
  changedFilePaths: string[]
): DiffAwareSignal {
  const normalizedErrors = errorFilePaths.map((p) => normalizePath(p));
  const normalizedChanged = changedFilePaths.map((p) => normalizePath(p));

  // Insufficient data: either list empty
  if (normalizedErrors.length === 0 || normalizedChanged.length === 0) {
    return {
      errorFiles: errorFilePaths,
      changedFiles: changedFilePaths,
      overlappingFiles: [],
      overlapRatio: 0,
      likelyRelated: false,
      nearMissDirectories: [],
      signal: "INSUFFICIENT_DATA",
    };
  }

  // Find exact file overlaps (reuse existing filesOverlap logic)
  const overlappingFiles: string[] = [];
  for (const errorFile of normalizedErrors) {
    for (const changedFile of normalizedChanged) {
      if (filesOverlap(changedFile, errorFile)) {
        overlappingFiles.push(errorFile);
        break; // no need to check more changed files for this error file
      }
    }
  }

  if (overlappingFiles.length > 0) {
    return {
      errorFiles: errorFilePaths,
      changedFiles: changedFilePaths,
      overlappingFiles,
      overlapRatio: overlappingFiles.length / normalizedErrors.length,
      likelyRelated: true,
      nearMissDirectories: [],
      signal: "STRONG_MATCH",
    };
  }

  // Check directory-level overlap
  const errorDirs = new Set(normalizedErrors.map(getDirectory).filter(Boolean));
  const changedDirs = new Set(normalizedChanged.map(getDirectory).filter(Boolean));

  const nearMissDirectories: string[] = [];
  for (const errorDir of errorDirs) {
    for (const changedDir of changedDirs) {
      if (errorDir === changedDir || errorDir.startsWith(changedDir + "/") || changedDir.startsWith(errorDir + "/")) {
        // Use the more specific (longer) directory as the near-miss
        nearMissDirectories.push(errorDir.length >= changedDir.length ? errorDir : changedDir);
      }
    }
  }

  // Deduplicate near-miss directories
  const uniqueNearMiss = [...new Set(nearMissDirectories)];

  if (uniqueNearMiss.length > 0) {
    return {
      errorFiles: errorFilePaths,
      changedFiles: changedFilePaths,
      overlappingFiles: [],
      overlapRatio: 0,
      likelyRelated: true,
      nearMissDirectories: uniqueNearMiss,
      signal: "DIRECTORY_MATCH",
    };
  }

  // No overlap at all
  return {
    errorFiles: errorFilePaths,
    changedFiles: changedFilePaths,
    overlappingFiles: [],
    overlapRatio: 0,
    likelyRelated: false,
    nearMissDirectories: [],
    signal: "NO_MATCH",
  };
}

function getDirectory(filePath: string): string {
  const lastSlash = filePath.lastIndexOf("/");
  return lastSlash > 0 ? filePath.slice(0, lastSlash) : "";
}
