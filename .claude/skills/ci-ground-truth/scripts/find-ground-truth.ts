#!/usr/bin/env bun

/**
 * find-ground-truth.ts
 *
 * Searches a repo's git history (via GitHub API) for provable CI failure
 * classifications: reverts (CODE_BREAK), retries (INTERMITTENT),
 * and fix-flaky commits (INTERMITTENT).
 *
 * Usage:
 *   bun run .claude/skills/ci-ground-truth/scripts/find-ground-truth.ts \
 *     --repo owner/repo --count 50 --since 2026-01-01
 *
 * Output: JSON array of ProvenCase objects.
 */

import { parseArgs } from "util";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ProvenCase {
  id: string;
  repo: string;
  proof_type: "revert" | "same_sha_retry" | "fix_commit";
  proven_classification: "CODE_BREAK" | "INTERMITTENT";
  original_commit?: string;
  original_message?: string;
  revert_commit?: string;
  fix_commit?: string;
  failed_run_id: number | null;
  failed_run_url?: string;
  evidence: string;
  confidence: "definitive" | "high" | "medium";
  github_url: string;
}

export interface CommitInput {
  sha: string;
  message: string;
  html_url: string;
}

// ---------------------------------------------------------------------------
// Pure functions (testable without side effects)
// ---------------------------------------------------------------------------

/**
 * Parse a revert commit message and extract the original PR number and title.
 *
 * Handles formats:
 *   - Revert "title (#PR)" (#revertPR)
 *   - Revert "title" (#revertPR)
 *   - Revert "title (#PR)"
 *   - revert "title"
 */
export function parseRevertMessage(
  message: string
): { originalPR?: string; originalTitle: string } | null {
  // Case-insensitive match for Revert "..." patterns
  const match = message.match(/^revert\s+"(.+?)"\s*(?:\(#\d+\))?$/i);
  if (!match) return null;

  const innerText = match[1];
  if (!innerText) return null;

  // Try to extract PR number from the inner text: "title (#1234)"
  const prMatch = innerText.match(/^(.*?)\s*\(#(\d+)\)$/);
  if (prMatch) {
    const originalTitle = prMatch[1];
    const originalPR = prMatch[2];
    if (!originalTitle || !originalPR) {
      return null;
    }

    return {
      originalTitle: originalTitle.trim(),
      originalPR,
    };
  }

  return { originalTitle: innerText.trim() };
}

/**
 * Parse a commit message for flaky-fix patterns.
 * Returns the matched pattern keyword or null.
 */
export function parseFlakyFixMessage(
  message: string
): { pattern: string } | null {
  const lowerMsg = message.toLowerCase();

  const patterns: { regex: RegExp; label: string }[] = [
    { regex: /\bskip flaky\b/, label: "skip flaky" },
    { regex: /\bdisable flaky\b/, label: "disable flaky" },
    { regex: /\bfix flaky\b/, label: "fix flaky" },
    { regex: /\bskip intermittent\b/, label: "skip intermittent" },
    { regex: /\bdisable intermittent\b/, label: "disable intermittent" },
    { regex: /\bquarantine\b/, label: "quarantine" },
    { regex: /\bdeflake\b/, label: "deflake" },
  ];

  for (const { regex, label } of patterns) {
    if (regex.test(lowerMsg)) {
      return { pattern: label };
    }
  }

  return null;
}

/**
 * Generate a kebab-case ID: {repoName}-{proofType}-{slug}
 * Max 80 characters.
 */
export function generateCaseId(
  repo: string,
  proofType: string,
  description: string
): string {
  // Use only the repo name (after the /)
  const repoName = repo.split("/").pop() || repo;

  // Kebab-case the proof type (fix_commit -> fix-commit)
  const proofTypeKebab = proofType.replace(/_/g, "-");

  // Convert description to kebab-case
  const slug = description
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ") // replace special chars with spaces
    .replace(/\s+/g, " ") // collapse whitespace
    .trim()
    .replace(/\s/g, "-"); // spaces to hyphens

  const raw = `${repoName}-${proofTypeKebab}-${slug}`;

  // Truncate to 80 chars, trimming at a word boundary (hyphen)
  if (raw.length <= 80) return raw;

  const truncated = raw.slice(0, 80);
  const lastHyphen = truncated.lastIndexOf("-");
  return lastHyphen > 20 ? truncated.slice(0, lastHyphen) : truncated;
}

/**
 * Check whether a case ID already exists in the ground truth set.
 */
export function isKnownCase(
  id: string,
  existingCases: { id: string }[]
): boolean {
  return existingCases.some((c) => c.id === id);
}

/**
 * Classify an array of commits into ProvenCase objects.
 * Pure function — no API calls. Deduplicates against existingCases.
 */
export function classifyCommits(
  repo: string,
  commits: CommitInput[],
  existingCases: { id: string }[]
): ProvenCase[] {
  const results: ProvenCase[] = [];

  for (const commit of commits) {
    const firstLine = commit.message.split("\n")[0] ?? commit.message;

    // 1. Check for revert pattern
    const revert = parseRevertMessage(firstLine);
    if (revert) {
      const id = generateCaseId(repo, "revert", revert.originalTitle);
      if (!isKnownCase(id, existingCases)) {
        results.push({
          id,
          repo,
          proof_type: "revert",
          proven_classification: "CODE_BREAK",
          original_message: revert.originalTitle,
          revert_commit: commit.sha,
          failed_run_id: null,
          evidence: `Commit was reverted in ${commit.sha.slice(0, 8)}. Original: "${revert.originalTitle}"${revert.originalPR ? ` (PR #${revert.originalPR})` : ""}.`,
          confidence: "definitive",
          github_url: commit.html_url,
        });
      }
      continue;
    }

    // 2. Check for flaky-fix pattern
    const flaky = parseFlakyFixMessage(firstLine);
    if (flaky) {
      const id = generateCaseId(repo, "fix_commit", firstLine);
      if (!isKnownCase(id, existingCases)) {
        results.push({
          id,
          repo,
          proof_type: "fix_commit",
          proven_classification: "INTERMITTENT",
          fix_commit: commit.sha,
          failed_run_id: null,
          evidence: `Commit ${commit.sha.slice(0, 8)} matches flaky-fix pattern "${flaky.pattern}" in message: "${firstLine}".`,
          confidence: "high",
          github_url: commit.html_url,
        });
      }
      continue;
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// API layer (side-effectful — not unit tested)
// ---------------------------------------------------------------------------

async function fetchCommits(
  repo: string,
  count: number,
  since?: string
): Promise<CommitInput[]> {
  const sinceArg = since ? `--input-end "${since}"` : "";
  const cmd = [
    "gh",
    "api",
    `repos/${repo}/commits`,
    "--paginate",
    "-q",
    '.[] | {sha: .sha, message: .commit.message, html_url: .html_url}',
    "-X",
    "GET",
  ];

  if (since) {
    cmd.push("-f", `since=${since}`);
  }
  cmd.push("-f", `per_page=${Math.min(count, 100)}`);

  const proc = Bun.spawn(cmd, {
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  await proc.exited;

  if (proc.exitCode !== 0) {
    throw new Error(`gh api failed: ${stderr}`);
  }

  // gh outputs one JSON object per line (NDJSON)
  const lines = stdout.trim().split("\n").filter(Boolean);
  const commits: CommitInput[] = [];

  for (const line of lines) {
    try {
      commits.push(JSON.parse(line));
    } catch {
      // skip malformed lines
    }
  }

  return commits.slice(0, count);
}

async function fetchRetryRuns(
  repo: string,
  count: number,
  since?: string
): Promise<ProvenCase[]> {
  // Find runs with run_attempt > 1 (retries that succeeded = proof of intermittent)
  const cmd = [
    "gh",
    "api",
    `repos/${repo}/actions/runs`,
    "-X",
    "GET",
    "-f",
    `per_page=${Math.min(count, 100)}`,
    "-f",
    "status=success",
    "-q",
    '.workflow_runs[] | select(.run_attempt > 1) | {id: .id, name: .name, head_sha: .head_sha, run_attempt: .run_attempt, html_url: .html_url, previous_attempt_url: .previous_attempt_url}',
  ];

  const proc = Bun.spawn(cmd, {
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  await proc.exited;

  if (proc.exitCode !== 0) {
    // Non-fatal — some repos may not have accessible runs
    console.error(`Warning: could not fetch retry runs: ${stderr}`);
    return [];
  }

  const lines = stdout.trim().split("\n").filter(Boolean);
  const results: ProvenCase[] = [];

  for (const line of lines) {
    try {
      const run = JSON.parse(line);
      const id = generateCaseId(
        repo,
        "same_sha_retry",
        `retry-${run.head_sha.slice(0, 8)}`
      );
      results.push({
        id,
        repo,
        proof_type: "same_sha_retry",
        proven_classification: "INTERMITTENT",
        original_commit: run.head_sha,
        failed_run_id: null, // Would need to fetch the previous attempt
        failed_run_url: run.previous_attempt_url || undefined,
        evidence: `Run ${run.id} succeeded on attempt ${run.run_attempt} for SHA ${run.head_sha.slice(0, 8)}, proving the failure on attempt 1 was intermittent.`,
        confidence: "definitive",
        github_url: run.html_url,
      });
    } catch {
      // skip malformed
    }
  }

  return results;
}

async function loadExistingCases(
  groundTruthPath?: string
): Promise<{ id: string }[]> {
  if (!groundTruthPath) return [];
  try {
    const file = Bun.file(groundTruthPath);
    const content = await file.json();
    return (content.cases || []).map((c: { id: string }) => ({ id: c.id }));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      repo: { type: "string" },
      count: { type: "string", default: "50" },
      since: { type: "string" },
      "ground-truth": { type: "string" },
      format: { type: "string", default: "json" },
    },
    strict: true,
  });

  if (!values.repo) {
    console.error("Usage: find-ground-truth --repo owner/repo [--count N] [--since YYYY-MM-DD]");
    process.exit(1);
  }

  const repo = values.repo;
  const count = parseInt(values.count || "50", 10);
  const since = values.since;
  const groundTruthPath = values["ground-truth"];

  const existing = await loadExistingCases(groundTruthPath);

  // Fetch commits and retry runs in parallel
  const [commits, retryRuns] = await Promise.all([
    fetchCommits(repo, count, since),
    fetchRetryRuns(repo, count, since),
  ]);

  // Classify commits (reverts + flaky fixes)
  const commitCases = classifyCommits(repo, commits, existing);

  // Deduplicate retry runs against existing + commit cases
  const allExisting = [...existing, ...commitCases.map((c) => ({ id: c.id }))];
  const retryResults = retryRuns.filter((r) => !isKnownCase(r.id, allExisting));

  const allCases = [...commitCases, ...retryResults];

  if (values.format === "summary") {
    const reverts = allCases.filter((c) => c.proof_type === "revert").length;
    const retries = allCases.filter(
      (c) => c.proof_type === "same_sha_retry"
    ).length;
    const fixes = allCases.filter((c) => c.proof_type === "fix_commit").length;

    console.log(`Found ${allCases.length} proven cases in ${repo}:`);
    console.log(`  ${reverts} reverts (CODE_BREAK)`);
    console.log(`  ${retries} retries (INTERMITTENT)`);
    console.log(`  ${fixes} flaky fixes (INTERMITTENT)`);
  } else {
    console.log(JSON.stringify(allCases, null, 2));
  }
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
