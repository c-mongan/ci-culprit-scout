import { createHash } from "crypto";

// Patterns to strip for normalization — order matters.
// The goal: the same logical error on different runs, machines, and commits
// should produce the same normalized string (and therefore the same signature).

const TIMESTAMP_PATTERN =
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?Z?\s*/g;
const LINE_NUMBER_PATTERN = /:(\d+)(:\d+)?(?=\)|\s|$)/g;
const HEX_ADDRESS_PATTERN = /0x[0-9a-fA-F]{4,}/g;
const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const LARGE_NUMBER_PATTERN = /\b\d{8,}\b/g;

// Expanded normalization patterns (Codex finding #6)
const TEMP_PATH_PATTERN = /\/(?:tmp|var\/folders|private\/tmp|home\/runner\/work\/_temp)\/[^\s'")]+/g;
const PORT_NUMBER_PATTERN = /(?:port\s+|:)\d{4,5}\b/gi;
const DURATION_PATTERN = /\b\d+(?:\.\d+)?(?:ms|s|sec|seconds|minutes?|min)\b/gi;
const PACKAGE_VERSION_PATTERN = /@\d+\.\d+\.\d+[\w.\-]*/g;
const GIT_SHA_IN_TEXT = /\b[0-9a-f]{7,40}\b/g;
const RUNNER_NAME_PATTERN = /(?:depot-\w+|runner-\w+|ubuntu-\w+|fv-az\d+\w*)/g;
const PID_PATTERN = /\bpid\s*[:=]?\s*\d+/gi;
const ANSI_ESCAPE_PATTERN = /\x1B(?:\[[0-9;]*[A-Za-z]|\([B0-9])/g;

export function normalizeError(errorText: string): string {
  let normalized = errorText;

  // Strip ANSI escape sequences first
  normalized = normalized.replace(ANSI_ESCAPE_PATTERN, "");

  // Strip timestamps
  normalized = normalized.replace(TIMESTAMP_PATTERN, "");

  // Strip line numbers from file paths (keep the file path)
  normalized = normalized.replace(LINE_NUMBER_PATTERN, "");

  // Strip hex addresses (memory pointers)
  normalized = normalized.replace(HEX_ADDRESS_PATTERN, "");

  // Strip UUIDs
  normalized = normalized.replace(UUID_PATTERN, "");

  // Strip temp/ephemeral paths
  normalized = normalized.replace(TEMP_PATH_PATTERN, "<tmp>");

  // Strip port numbers (varies between CI runs)
  normalized = normalized.replace(PORT_NUMBER_PATTERN, "<port>");

  // Strip duration values (timing varies per run)
  normalized = normalized.replace(DURATION_PATTERN, "<duration>");

  // Strip package versions (e.g., @1.2.3, @0.55.1)
  normalized = normalized.replace(PACKAGE_VERSION_PATTERN, "@<ver>");

  // Strip git SHAs embedded in error text
  normalized = normalized.replace(GIT_SHA_IN_TEXT, "<sha>");

  // Strip runner/machine names
  normalized = normalized.replace(RUNNER_NAME_PATTERN, "<runner>");

  // Strip PIDs
  normalized = normalized.replace(PID_PATTERN, "pid <pid>");

  // Strip large numeric IDs (run IDs, etc.)
  normalized = normalized.replace(LARGE_NUMBER_PATTERN, "");

  // Collapse whitespace
  normalized = normalized.replace(/\s+/g, " ").trim();

  return normalized;
}

export function createErrorSignature(errorText: string): string {
  const normalized = normalizeError(errorText);
  return createHash("sha256").update(normalized).digest("hex").slice(0, 16);
}

// --- Error history matching --------------------------------------------------

export interface ErrorHistoryMatch {
  signature: string;
  normalizedError: string;
  matchCount: number;       // how many recent failures had this same error (unique commits)
  commitShas: string[];     // which commits had this error (proves cross-commit = flaky)
  isRecurring: boolean;     // true if same error on 2+ different commits
}

/**
 * Compare current errors against historical errors from past CI runs.
 * Pure function — no API calls. Compares normalized error signatures to
 * detect recurring-vs-new errors without overclaiming the cause.
 *
 * @param currentErrors - Error messages from the current CI run
 * @param historicalErrors - Error messages from past CI runs, grouped by commit
 * @returns One ErrorHistoryMatch per unique current error
 */
export function matchErrorSignatures(
  currentErrors: string[],
  historicalErrors: { commitSha: string; errors: string[] }[]
): ErrorHistoryMatch[] {
  if (currentErrors.length === 0) return [];

  // Build a lookup: signature → Set<commitSha> from historical data
  const historyBySignature = new Map<string, Set<string>>();
  for (const { commitSha, errors } of historicalErrors) {
    for (const error of errors) {
      const sig = createErrorSignature(error);
      if (!historyBySignature.has(sig)) {
        historyBySignature.set(sig, new Set());
      }
      historyBySignature.get(sig)!.add(commitSha);
    }
  }

  // Deduplicate current errors by signature so we return one match per unique error
  const seen = new Set<string>();
  const results: ErrorHistoryMatch[] = [];

  for (const error of currentErrors) {
    const sig = createErrorSignature(error);
    if (seen.has(sig)) continue;
    seen.add(sig);

    const normalized = normalizeError(error);
    const matchingCommits = historyBySignature.get(sig);
    const commitShas = matchingCommits ? [...matchingCommits] : [];
    const matchCount = commitShas.length;

    results.push({
      signature: sig,
      normalizedError: normalized,
      matchCount,
      commitShas,
      isRecurring: matchCount >= 2,
    });
  }

  return results;
}

export function matchErrorSignaturesFromHistory(
  currentErrors: string[],
  historicalEntries: { commitSha: string; errorSignatures: string[] }[]
): ErrorHistoryMatch[] {
  if (currentErrors.length === 0) return [];

  const historyBySignature = new Map<string, Set<string>>();
  for (const { commitSha, errorSignatures } of historicalEntries) {
    for (const signature of errorSignatures) {
      if (!historyBySignature.has(signature)) {
        historyBySignature.set(signature, new Set());
      }
      historyBySignature.get(signature)!.add(commitSha);
    }
  }

  const seen = new Set<string>();
  const results: ErrorHistoryMatch[] = [];

  for (const error of currentErrors) {
    const signature = createErrorSignature(error);
    if (seen.has(signature)) continue;
    seen.add(signature);

    const normalizedError = normalizeError(error);
    const matchingCommits = historyBySignature.get(signature);
    const commitShas = matchingCommits ? [...matchingCommits] : [];
    const matchCount = commitShas.length;

    results.push({
      signature,
      normalizedError,
      matchCount,
      commitShas,
      isRecurring: matchCount >= 2,
    });
  }

  return results;
}
