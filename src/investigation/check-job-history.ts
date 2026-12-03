/**
 * Job history checker — reads PostHog `ci-metrics-job` events and turns them
 * into structured intermittent/health signals for a single job.
 */

import {
  analyzeJobHistory,
  type CIJobHistoryEntry,
  type JobHistorySignal,
} from "../posthog/job-history";
import { callPostHogTool } from "./posthog-query";

export interface CheckJobHistoryInput {
  repo: string;
  jobName: string;
  branch?: string;
  workflowName?: string;
  excludeRunId?: number | string;
  /** Maximum number of recent runs to analyze (default: 20) */
  maxRuns?: number;
  /** Time window in days for the query (default: 14) */
  daysBack?: number;
}

export interface CheckJobHistoryOutput {
  runs: CIJobHistoryEntry[];
  signal: JobHistorySignal;
  summary: {
    historySource: "posthog";
    repo: string;
    jobName: string;
    branch?: string;
    workflowName?: string;
    runsChecked: number;
    verdict: string;
  };
}

export type PostHogQueryRunner = (request: {
  tool: string;
  args: Record<string, unknown>;
}) => Promise<unknown>;

interface PostHogJobHistoryRow {
  conclusion?: string;
  sha?: string;
  branch?: string;
  run_id?: string | number;
  workflow_name?: string;
  started_at?: string;
  completed_at?: string;
  actor?: string;
  timestamp?: string;
}

export async function checkJobHistory(
  input: CheckJobHistoryInput,
  runPostHogQuery: PostHogQueryRunner = callPostHogTool
): Promise<CheckJobHistoryOutput> {
  if (!process.env.POSTHOG_API_KEY) {
    throw new Error("POSTHOG_API_KEY is required to query ci-metrics-job history.");
  }

  const maxRuns = input.maxRuns ?? 20;
  const daysBack = input.daysBack ?? 14;
  const result = await runPostHogQuery({
    tool: "query-run",
    args: {
      query: {
        kind: "HogQLQuery",
        query: buildJobHistoryQuery(input, maxRuns, daysBack),
      },
    },
  });

  const runs = extractRowsFromQueryResult(result)
    .map(normalizeJobHistoryRow)
    .filter((entry): entry is CIJobHistoryEntry => entry !== null);
  const signal = analyzeJobHistory(runs);

  return {
    runs,
    signal,
    summary: {
      historySource: "posthog",
      repo: input.repo,
      jobName: input.jobName,
      branch: input.branch,
      workflowName: input.workflowName,
      runsChecked: runs.length,
      verdict: buildVerdict(signal),
    },
  };
}

function buildJobHistoryQuery(
  input: CheckJobHistoryInput,
  maxRuns: number,
  daysBack: number
): string {
  const repoVariants = buildRepoVariants(input.repo);
  const clauses = [
    "event = 'ci-metrics-job'",
    `coalesce(properties.repository, properties.repo) IN (${repoVariants.map((value) => `'${escapeHogqlString(value)}'`).join(", ")})`,
    `properties.name = '${escapeHogqlString(input.jobName)}'`,
    `timestamp >= now() - INTERVAL ${daysBack} DAY`,
  ];

  if (input.branch) {
    clauses.push(`properties.ref = '${escapeHogqlString(input.branch)}'`);
  }

  if (input.workflowName) {
    clauses.push(`properties.workflow = '${escapeHogqlString(input.workflowName)}'`);
  }

  if (input.excludeRunId != null) {
    clauses.push(`toString(properties.runId) != '${escapeHogqlString(String(input.excludeRunId))}'`);
  }

  return [
    "SELECT",
    "  properties.conclusion AS conclusion,",
    "  properties.sha AS sha,",
    "  properties.ref AS branch,",
    "  properties.runId AS run_id,",
    "  properties.workflow AS workflow_name,",
    "  properties.started_at AS started_at,",
    "  properties.completed_at AS completed_at,",
    "  properties.actor AS actor,",
    "  timestamp AS timestamp",
    "FROM events",
    `WHERE ${clauses.join("\n  AND ")}`,
    "ORDER BY timestamp DESC",
    `LIMIT ${maxRuns}`,
  ].join("\n");
}

function normalizeJobHistoryRow(row: PostHogJobHistoryRow): CIJobHistoryEntry | null {
  const conclusion = normalizeConclusion(row.conclusion);
  const timestamp = coerceNonEmptyString(row.completed_at)
    ?? coerceNonEmptyString(row.started_at)
    ?? coerceNonEmptyString(row.timestamp);

  if (!conclusion || !timestamp) {
    return null;
  }

  return {
    conclusion,
    timestamp,
    sha: coerceNonEmptyString(row.sha),
    runId: coerceNonEmptyString(row.run_id),
    workflowName: coerceNonEmptyString(row.workflow_name),
    branch: coerceNonEmptyString(row.branch),
    startedAt: coerceNonEmptyString(row.started_at),
    completedAt: coerceNonEmptyString(row.completed_at),
    actor: coerceNonEmptyString(row.actor),
  };
}

function normalizeConclusion(value: unknown): CIJobHistoryEntry["conclusion"] | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  return normalized;
}

function coerceNonEmptyString(value: unknown): string | undefined {
  if (value == null) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
}

function buildVerdict(signal: JobHistorySignal): string {
  if (signal.sampleSize === 0) {
    return "No PostHog ci-metrics-job history found for this job.";
  }

  if (signal.likelyIntermittent) {
    return `LIKELY INTERMITTENT — ${signal.failures}/${signal.successes + signal.failures} recent evaluated runs failed with passes interleaved.`;
  }

  if (signal.currentStreak.type === "failure" && signal.currentStreak.length >= 3) {
    return `FAILURE STREAK — ${signal.currentStreak.length} consecutive failures in recent history.`;
  }

  if (signal.failures === 0) {
    return `STABLE GREEN — ${signal.sampleSize} recent runs without a failure.`;
  }

  if (signal.mixedHistory) {
    return `MIXED HISTORY — ${signal.failures} failures and ${signal.successes} successes across recent runs.`;
  }

  return `LIMITED SIGNAL — ${signal.failures} failure(s) across ${signal.sampleSize} sampled runs.`;
}

function extractRowsFromQueryResult(result: unknown): PostHogJobHistoryRow[] {
  if (Array.isArray(result)) {
    return result as PostHogJobHistoryRow[];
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
  if (Array.isArray(maybeResults) && maybeResults.every((row) => !Array.isArray(row))) {
    return maybeResults as PostHogJobHistoryRow[];
  }

  const maybeColumns = (result as { columns?: unknown }).columns;
  if (Array.isArray(maybeColumns) && Array.isArray(maybeResults) && maybeResults.every(Array.isArray)) {
    return (maybeResults as unknown[][]).map((row) => {
      const obj: Record<string, unknown> = {};
      for (let i = 0; i < maybeColumns.length; i++) {
        obj[String(maybeColumns[i])] = row[i];
      }
      return obj as PostHogJobHistoryRow;
    });
  }

  const maybeData = (result as { data?: unknown }).data;
  if (maybeData) {
    return extractRowsFromQueryResult(maybeData);
  }

  return [];
}

function escapeHogqlString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function buildRepoVariants(repo: string): string[] {
  const normalized = repo.trim();
  if (!normalized) return [repo];

  const slug = normalized.includes("/") ? normalized.split("/").filter(Boolean).pop() ?? normalized : normalized;
  return Array.from(new Set([normalized, slug]));
}
