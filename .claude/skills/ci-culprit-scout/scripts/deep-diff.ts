#!/usr/bin/env bun
/**
 * Deep diff — fetches full file contents at two SHAs and diffs locally.
 * Bypasses GitHub's truncated patch API (which cuts off at ~3000 lines).
 *
 * Usage: bun run deep-diff.ts <owner/repo> <file_path> <base_sha> <head_sha>
 * Output: JSON with full unified diff, additions, deletions, and key changes.
 */

import { createUnifiedDiff } from "../../../../src/utils/unified-diff";

export interface GhCommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface GhCliErrorDetails {
  command: string[];
  exitCode: number;
  stderr: string;
  kind: "auth" | "transport" | "not-found" | "unexpected";
}

export class GhCliError extends Error implements GhCliErrorDetails {
  command: string[];

  exitCode: number;

  stderr: string;

  kind: GhCliErrorDetails["kind"];

  constructor(details: GhCliErrorDetails) {
    super(buildGhErrorMessage(details.command, details.kind, details.exitCode));
    this.name = "GhCliError";
    this.command = details.command;
    this.exitCode = details.exitCode;
    this.stderr = details.stderr;
    this.kind = details.kind;
  }
}

export type GhApiRunner = (command: string[]) => Promise<GhCommandResult>;

const [repo, filePath, baseSha, headSha] = process.argv.slice(2);

if (import.meta.main) {
  if (!repo || !filePath || !baseSha || !headSha) {
    console.error(JSON.stringify({
      error: "Usage: deep-diff.ts <owner/repo> <file_path> <base_sha> <head_sha>",
    }));
    process.exit(1);
  }

  try {
    const result = await runDeepDiff(repo, filePath, baseSha, headSha);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(stringifyGhError(error));
    process.exit(1);
  }
}

export async function fetchFileAtSha(
  repo: string,
  path: string,
  sha: string,
  runGhApi: GhApiRunner = runGhApiText
): Promise<string | null> {
  const command = [
    "gh", "api",
    `repos/${repo}/contents/${path}?ref=${sha}`,
    "-H", "Accept: application/vnd.github.raw+json",
  ];
  const result = await runGhApi(command);

  if (result.exitCode === 0) {
    return result.stdout;
  }

  const kind = classifyGhFailure(result.stderr);
  if (kind === "not-found") {
    return null;
  }

  throw new GhCliError({
    command,
    exitCode: result.exitCode,
    stderr: result.stderr,
    kind,
  });
}

export async function runDeepDiff(
  repo: string,
  filePath: string,
  baseSha: string,
  headSha: string,
  runGhApi: GhApiRunner = runGhApiText
) {
  const [baseContent, headContent] = await Promise.all([
    fetchFileAtSha(repo, filePath, baseSha, runGhApi),
    fetchFileAtSha(repo, filePath, headSha, runGhApi),
  ]);

  if (baseContent === null && headContent === null) {
    throw new Error("File not found at either SHA");
  }

  const baseText = baseContent ?? "";
  const headText = headContent ?? "";
  const baseLines = baseText.split("\n");
  const headLines = headText.split("\n");
  const diff = createUnifiedDiff(baseText, headText, {
    baseLabel: `a/${filePath}`,
    headLabel: `b/${filePath}`,
  });

  const versionChanges: { package: string; from: string; to: string }[] = [];
  const versionPattern = /(?:version\s*=\s*"([^"]+)"|"version":\s*"([^"]+)")/;
  const namePattern = /(?:name\s*=\s*"([^"]+)"|"name":\s*"([^"]+)")/;

  function extractPackages(lines: string[]): Map<string, string> {
    const packages = new Map<string, string>();
    let currentName = "";
    for (const line of lines) {
      const nameMatch = line.match(namePattern);
      if (nameMatch) {
        currentName = nameMatch[1] || nameMatch[2] || "";
      }
      const verMatch = line.match(versionPattern);
      if (verMatch && currentName) {
        packages.set(currentName, verMatch[1] || verMatch[2] || "");
      }
    }
    return packages;
  }

  const basePkgs = extractPackages(baseLines);
  const headPkgs = extractPackages(headLines);

  for (const [pkg, headVer] of headPkgs) {
    const baseVer = basePkgs.get(pkg);
    if (baseVer && baseVer !== headVer) {
      versionChanges.push({ package: pkg, from: baseVer, to: headVer });
    } else if (!baseVer) {
      versionChanges.push({ package: pkg, from: "(new)", to: headVer });
    }
  }

  for (const [pkg, baseVer] of basePkgs) {
    if (!headPkgs.has(pkg)) {
      versionChanges.push({ package: pkg, from: baseVer, to: "(removed)" });
    }
  }

  return {
    file: filePath,
    baseSha: baseSha.slice(0, 8),
    headSha: headSha.slice(0, 8),
    baseLines: baseLines.length,
    headLines: headLines.length,
    addedLines: diff.addedLines,
    removedLines: diff.removedLines,
    versionChanges: versionChanges.length > 0 ? versionChanges : undefined,
    ...(diff.patch.length <= 12000
      ? { patch: diff.patch }
      : {
          patchPreview: diff.patch.split("\n").slice(0, 400).join("\n"),
          note: `Diff too large (${diff.addedLines}+ / ${diff.removedLines}-). Showing patch preview + version changes.`,
        }),
  };
}

export async function runGhApiText(command: string[]): Promise<GhCommandResult> {
  const proc = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  return { stdout, stderr, exitCode };
}

function classifyGhFailure(stderr: string): GhCliErrorDetails["kind"] {
  const lower = stderr.toLowerCase();

  if (
    lower.includes("authentication") ||
    lower.includes("unauthorized") ||
    lower.includes("forbidden") ||
    lower.includes("permission denied") ||
    /\b401\b/.test(lower) ||
    /\b403\b/.test(lower) ||
    lower.includes("must authenticate") ||
    lower.includes("resource not accessible") ||
    lower.includes("login")
  ) {
    return "auth";
  }

  if (
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("transport") ||
    lower.includes("connection reset") ||
    lower.includes("connection refused") ||
    lower.includes("network") ||
    lower.includes("dns") ||
    lower.includes("could not resolve host") ||
    lower.includes("temporary failure") ||
    lower.includes("proxy") ||
    lower.includes("tls") ||
    lower.includes("x509") ||
    lower.includes("eof") ||
    lower.includes("broken pipe")
  ) {
    return "transport";
  }

  if (lower.includes("not found") || /\b404\b/.test(lower)) {
    return "not-found";
  }

  return "unexpected";
}

function buildGhErrorMessage(command: string[], kind: GhCliErrorDetails["kind"], exitCode: number): string {
  return `gh command failed (${kind}, exit ${exitCode}): ${command.join(" ")}`;
}

function stringifyGhError(error: unknown): string {
  if (error instanceof GhCliError) {
    return JSON.stringify({
      error: error.message,
      kind: error.kind,
      exitCode: error.exitCode,
      stderr: error.stderr,
      command: error.command,
    });
  }

  if (error instanceof Error) {
    return JSON.stringify({
      error: error.message,
    });
  }

  return JSON.stringify({
    error: String(error),
  });
}
