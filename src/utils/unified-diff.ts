import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";

export interface UnifiedDiff {
  patch: string;
  addedLines: number;
  removedLines: number;
}

export function createUnifiedDiff(
  baseContent: string,
  headContent: string,
  labels: { baseLabel: string; headLabel: string }
): UnifiedDiff {
  if (baseContent === headContent) {
    return { patch: "", addedLines: 0, removedLines: 0 };
  }

  const safeBaseLabel = sanitizeDiffLabel(labels.baseLabel, "base.txt");
  const safeHeadLabel = sanitizeDiffLabel(labels.headLabel, "head.txt");
  const tempRoot = mkdtempSync(join(tmpdir(), "ci-culprit-scout-diff-"));
  const basePath = buildTempFilePath(tempRoot, safeBaseLabel, "base.txt");
  const headPath = buildTempFilePath(tempRoot, safeHeadLabel, "head.txt");

  try {
    writeFileSync(basePath, baseContent);
    writeFileSync(headPath, headContent);

    const diffProc = Bun.spawnSync(
      ["git", "diff", "--no-index", "--no-ext-diff", "--text", "--unified=3", "--", basePath, headPath],
      { stdout: "pipe", stderr: "pipe" }
    );

    if (diffProc.exitCode !== 0 && diffProc.exitCode !== 1) {
      const stderr = diffProc.stderr.toString().trim();
      throw new Error(stderr || "git diff failed");
    }

    const rawPatch = diffProc.stdout.toString();
    const patch = rawPatch
      .replaceAll(`a${basePath}`, `a/${safeBaseLabel}`)
      .replaceAll(`b${headPath}`, `b/${safeHeadLabel}`)
      .replaceAll(basePath, safeBaseLabel)
      .replaceAll(headPath, safeHeadLabel);

    return {
      patch,
      addedLines: countPatchLines(patch, "+"),
      removedLines: countPatchLines(patch, "-"),
    };
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

function buildTempFilePath(root: string, label: string, fallback: string): string {
  const candidate = resolve(root, label || fallback);
  const rootWithSep = root.endsWith("/") ? root : `${root}/`;
  if (candidate !== root && !candidate.startsWith(rootWithSep)) {
    return join(root, fallback);
  }
  mkdirSync(dirname(candidate), { recursive: true });
  return candidate;
}

function sanitizeDiffLabel(label: string, fallback: string): string {
  const normalizedLabel = label
    .replace(/\\/g, "/")
    .replace(/^[/]+/, "");

  const withoutGitPrefix = normalizedLabel.replace(/^[ab]\//, "");

  const segments = withoutGitPrefix
    .split("/")
    .filter(Boolean);

  if (segments.some((segment) => segment === "." || segment === "..")) {
    return fallback;
  }

  return segments.length > 0 ? segments.join("/") : fallback;
}

function countPatchLines(patch: string, prefix: "+" | "-"): number {
  const header = prefix === "+" ? "+++" : "---";
  return patch
    .split("\n")
    .filter((line) => line.startsWith(prefix) && !line.startsWith(header))
    .length;
}
