/**
 * Error history checker — compares current error signatures against recent
 * failed runs of the same job to detect recurring error history.
 *
 * Scripts collect, LLM reasons: this script fetches logs from past runs,
 * extracts errors, and compares signatures. The LLM decides what it means.
 */

import { extractLogStructure } from "../extractors/log-structure";
import {
  matchErrorSignatures,
  matchErrorSignaturesFromHistory,
} from "../utils/error-signature";
import {
  runGhApiText,
  type GhApiRunner,
} from "./deep-logs";
import { callPostHogTool } from "./posthog-query";

export interface CheckErrorHistoryInput {
  repo: string;
  jobName: string;
  currentErrors: string[];
  currentRunId: number;
  /** How many recent failed runs to check (default: 5) */
  maxRuns?: number;
  /** Preferred historical data source */
  historyProvider?: "auto" | "github" | "posthog";
  /** How far back to look in PostHog event history */
  daysBack?: number;
}

export interface CheckErrorHistoryOutput {
  recurringErrors: Array<{
    signature: string;
    normalizedError: string;
    matchCount: number;
    commitShas: string[];
    isRecurring: true;
  }>;
  newErrors: Array<{
    signature: string;
    normalizedError: string;
    matchCount: number;
    isRecurring: false;
  }>;
  summary: {
    totalCurrentErrors: number;
    recurringCount: number;
    newCount: number;
    runsChecked: number;
    historySource: "posthog" | "github" | "none";
    verdict: string;
  };
}

export type PostHogQueryRunner = (request: {
  tool: string;
  args: Record<string, unknown>;
}) => Promise<unknown>;

export async function checkErrorHistory(
  input: CheckErrorHistoryInput,
  runGhApi: GhApiRunner = runGhApiText,
  runPostHogQuery: PostHogQueryRunner = callPostHogTool
): Promise<CheckErrorHistoryOutput> {
  const maxRuns = input.maxRuns ?? 5;
  const historyProvider = input.historyProvider ?? "auto";
  const daysBack = input.daysBack ?? 30;

  let source: "posthog" | "github" | "none" = "none";
  let runsChecked = 0;
  let recurringErrors: CheckErrorHistoryOutput["recurringErrors"] = [];
  let newErrors: CheckErrorHistoryOutput["newErrors"] = [];

  if (historyProvider !== "github" && process.env.POSTHOG_API_KEY) {
    try {
      const history = await fetchHistoricalSignaturesFromPostHog(
        input.repo,
        input.jobName,
        input.currentRunId,
        maxRuns,
        daysBack,
        runPostHogQuery
      );

      const matches = matchErrorSignaturesFromHistory(input.currentErrors, history);
      recurringErrors = matches
        .filter((m) => m.isRecurring)
        .map((m) => ({
          signature: m.signature,
          normalizedError: m.normalizedError,
          matchCount: m.matchCount,
          commitShas: m.commitShas,
          isRecurring: true as const,
        }));
      newErrors = matches
        .filter((m) => !m.isRecurring)
        .map((m) => ({
          signature: m.signature,
          normalizedError: m.normalizedError,
          matchCount: m.matchCount,
          isRecurring: false as const,
        }));

      source = history.length > 0 ? "posthog" : "none";
      runsChecked = history.length;
    } catch (error) {
      if (historyProvider === "posthog") {
        throw error;
      }
    }
  } else if (historyProvider === "posthog") {
    throw new Error("POSTHOG_API_KEY is required for historyProvider=posthog.");
  }

  if (source === "none" && historyProvider !== "posthog") {
    const recentRuns = await fetchRecentFailedRuns(
      input.repo,
      input.jobName,
      input.currentRunId,
      maxRuns,
      runGhApi
    );

    const historicalErrors: { commitSha: string; errors: string[] }[] = [];
    for (const run of recentRuns) {
      const errors = await fetchJobErrors(
        input.repo,
        run.jobId,
        runGhApi
      );
      if (errors.length > 0) {
        historicalErrors.push({
          commitSha: run.headSha,
          errors,
        });
      }
    }

    const matches = matchErrorSignatures(input.currentErrors, historicalErrors);
    recurringErrors = matches
      .filter((m) => m.isRecurring)
      .map((m) => ({
        signature: m.signature,
        normalizedError: m.normalizedError,
        matchCount: m.matchCount,
        commitShas: m.commitShas,
        isRecurring: true as const,
      }));
    newErrors = matches
      .filter((m) => !m.isRecurring)
      .map((m) => ({
        signature: m.signature,
        normalizedError: m.normalizedError,
        matchCount: m.matchCount,
        isRecurring: false as const,
      }));
    source = recentRuns.length > 0 ? "github" : "none";
    runsChecked = recentRuns.length;
  }

  // 5. Build verdict
  const totalCurrentErrors = recurringErrors.length + newErrors.length;
  const recurringCount = recurringErrors.length;
  const newCount = newErrors.length;

  let verdict: string;
  if (recurringCount === 0 && newCount === 0) {
    verdict = "No errors to analyze.";
  } else if (recurringCount > 0 && newCount === 0) {
    verdict = `RECURRENT HISTORY — ${recurringCount} error(s) seen across multiple commits.`;
  } else if (recurringCount === 0 && newCount > 0) {
    verdict = `ALL NEW — ${newCount} error(s) not seen in recent history (likely code break).`;
  } else {
    verdict = `MIXED HISTORY — ${recurringCount} recurring error(s), ${newCount} new error(s).`;
  }

  return {
    recurringErrors,
    newErrors,
    summary: {
      totalCurrentErrors,
      recurringCount,
      newCount,
      runsChecked,
      historySource: source,
      verdict,
    },
  };
}

// --- Internal helpers --------------------------------------------------------

interface RecentRun {
  runId: number;
  jobId: number;
  headSha: string;
}

interface PostHogHistoryRow {
  run_id?: string;
  head_sha?: string;
  culprit_sha?: string;
  error_signatures?: unknown;
}

async function fetchRecentFailedRuns(
  repo: string,
  jobName: string,
  currentRunId: number,
  maxRuns: number,
  runGhApi: GhApiRunner
): Promise<RecentRun[]> {
  // Use gh run list to find recent failed runs, then match job names
  const result = await runGhApi([
    "gh", "run", "list",
    "--repo", repo,
    "--status", "failure",
    "--limit", String(maxRuns + 5), // fetch extras in case some don't match
    "--json", "databaseId,headSha,workflowName",
  ]);

  if (result.exitCode !== 0) {
    throw new Error(`Failed to list runs: ${result.stderr}`);
  }

  const runs = JSON.parse(result.stdout || "[]") as Array<{
    databaseId: number;
    headSha: string;
    workflowName: string;
  }>;

  // Filter out the current run
  const otherRuns = runs.filter((r) => r.databaseId !== currentRunId);

  // For each run, find the matching failed job
  const matched: RecentRun[] = [];
  for (const run of otherRuns) {
    if (matched.length >= maxRuns) break;

    const jobResult = await runGhApi([
      "gh", "api",
      `repos/${repo}/actions/runs/${run.databaseId}/jobs`,
      "--jq",
      `.jobs[] | select(.conclusion == "failure" and (.name | ascii_downcase | contains("${jobName.toLowerCase()}"))) | {id, name}`,
    ]);

    if (jobResult.exitCode !== 0) continue;

    const jobLines = jobResult.stdout.trim().split("\n").filter(Boolean);
    for (const line of jobLines) {
      try {
        const job = JSON.parse(line) as { id: number; name: string };
        matched.push({
          runId: run.databaseId,
          jobId: job.id,
          headSha: run.headSha,
        });
        break; // one matching job per run is enough
      } catch {
        // skip unparseable lines
      }
    }
  }

  return matched;
}

async function fetchJobErrors(
  repo: string,
  jobId: number,
  runGhApi: GhApiRunner
): Promise<string[]> {
  const logResult = await runGhApi([
    "gh", "api",
    `repos/${repo}/actions/jobs/${jobId}/logs`,
  ]);

  if (logResult.exitCode !== 0) return [];

  const structure = extractLogStructure(logResult.stdout);
  return structure.errors.map((e) => e.message);
}

async function fetchHistoricalSignaturesFromPostHog(
  repo: string,
  jobName: string,
  currentRunId: number,
  maxRuns: number,
  daysBack: number,
  runPostHogQuery: PostHogQueryRunner
): Promise<Array<{ commitSha: string; errorSignatures: string[] }>> {
  const result = await runPostHogQuery({
    tool: "query-run",
    args: {
      query: {
        kind: "HogQLQuery",
        query: [
          "SELECT",
          "  properties.run_id AS run_id,",
          "  properties.head_sha AS head_sha,",
          "  properties.culprit_sha AS culprit_sha,",
          "  properties.error_signatures AS error_signatures",
          "FROM events",
          "WHERE event = 'ci-failure-analysis'",
          `  AND properties.repo = '${escapeHogqlString(repo)}'`,
          `  AND properties.job_name = '${escapeHogqlString(jobName)}'`,
          `  AND properties.run_id != '${escapeHogqlString(String(currentRunId))}'`,
          `  AND timestamp >= now() - INTERVAL ${daysBack} DAY`,
          "ORDER BY timestamp DESC",
          `LIMIT ${maxRuns}`,
        ].join("\n"),
      },
    },
  });

  const rows = extractRowsFromQueryResult(result);
  return rows
    .map((row) => ({
      commitSha: row.head_sha || row.culprit_sha || row.run_id || "",
      errorSignatures: normalizeErrorSignatureList(row.error_signatures),
    }))
    .filter((row) => row.commitSha && row.errorSignatures.length > 0);
}

function extractRowsFromQueryResult(result: unknown): PostHogHistoryRow[] {
  if (Array.isArray(result)) {
    return result as PostHogHistoryRow[];
  }

  if (typeof result === "string") {
    const trimmed = result.trim();
    if (!trimmed) return [];
    try {
      return extractRowsFromQueryResult(JSON.parse(trimmed));
    } catch {
      return [];
    }
  }

  if (!result || typeof result !== "object") {
    return [];
  }

  const maybeContent = (result as { content?: Array<{ text?: string }> }).content;
  if (Array.isArray(maybeContent) && maybeContent.length > 0) {
    return maybeContent.flatMap((entry) => extractRowsFromQueryResult(entry.text ?? ""));
  }

  const maybeResults = (result as { results?: unknown }).results;
  if (Array.isArray(maybeResults)) {
    return maybeResults as PostHogHistoryRow[];
  }

  const maybeColumns = (result as { columns?: unknown; results?: unknown }).columns;
  if (Array.isArray(maybeColumns) && Array.isArray(maybeResults) && maybeResults.every(Array.isArray)) {
    return (maybeResults as unknown[][]).map((row) => {
      const obj: Record<string, unknown> = {};
      for (let i = 0; i < maybeColumns.length; i++) {
        const key = String(maybeColumns[i]);
        obj[key] = row[i];
      }
      return obj as PostHogHistoryRow;
    });
  }

  const maybeData = (result as { data?: unknown }).data;
  if (maybeData) {
    return extractRowsFromQueryResult(maybeData);
  }

  return [];
}

function normalizeErrorSignatureList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return normalizeErrorSignatureList(parsed);
    } catch {
      return trimmed.split(",").map((item) => item.trim()).filter(Boolean);
    }
  }

  return [];
}

function escapeHogqlString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}
