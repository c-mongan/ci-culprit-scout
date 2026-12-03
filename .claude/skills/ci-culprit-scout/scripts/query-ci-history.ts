#!/usr/bin/env bun
/**
 * Semantic CI history / memory tool.
 * Hides PostHog and helper-script plumbing behind a small set of history queries
 * the agent can reason about directly.
 *
 * Usage:
 *   echo '{"queryType":"recent_failures","repo":"owner/repo"}' \
 *     | bun run .claude/skills/ci-culprit-scout/scripts/query-ci-history.ts
 */

import {
  checkErrorHistory,
  type CheckErrorHistoryOutput,
  type PostHogQueryRunner as ErrorHistoryPostHogRunner,
} from "./check-error-history";
import {
  checkJobHistory,
  type CheckJobHistoryOutput,
  type PostHogQueryRunner as JobHistoryPostHogRunner,
} from "./check-job-history";
import { callPostHogTool } from "./posthog-query";
import type { GhApiRunner } from "./deep-logs";
import { runGhApiText } from "./deep-logs";

type QueryType = "recent_failures" | "job_history" | "last_green" | "error_history";

export interface QueryCiHistoryInput {
  queryType: QueryType;
  repo: string;
  jobName?: string;
  branch?: string;
  workflowName?: string;
  currentErrors?: string[];
  currentRunId?: number;
  excludeRunId?: number | string;
  failureTimestamp?: string;
  maxRuns?: number;
  daysBack?: number;
  hoursBack?: number;
  limit?: number;
}

export type QueryCiHistoryOutput =
  | {
      queryType: "recent_failures";
      repo: string;
      count: number;
      failures: RecentFailureRow[];
      summary: string;
    }
  | {
      queryType: "job_history";
      repo: string;
      result: CheckJobHistoryOutput;
    }
  | {
      queryType: "last_green";
      repo: string;
      jobName: string;
      branch?: string;
      lastGreen: LastGreenRow | null;
      summary: string;
    }
  | {
      queryType: "error_history";
      repo: string;
      jobName: string;
      result: CheckErrorHistoryOutput;
    };

export type PostHogQueryRunner = (request: {
  tool: string;
  args: Record<string, unknown>;
}) => Promise<unknown>;

interface RecentFailureRow {
  run_id?: string | number;
  job_name?: string;
  sha?: string;
  branch?: string;
  repo?: string;
  conclusion?: string;
  timestamp?: string;
}

interface LastGreenRow {
  last_green_sha?: string;
  timestamp?: string;
}

if (import.meta.main) {
  const raw = await Bun.stdin.text();
  let input: QueryCiHistoryInput;

  try {
    input = JSON.parse(raw);
  } catch {
    console.error(JSON.stringify({ error: "Invalid JSON input. Expected: {queryType, repo, ...}" }));
    process.exit(1);
  }

  if (!input.queryType || !input.repo) {
    console.error(JSON.stringify({ error: "Missing required fields: queryType, repo" }));
    process.exit(1);
  }

  try {
    const result = await queryCiHistory(input);
    console.log(JSON.stringify(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ error: message }));
    process.exit(1);
  }
}

export async function queryCiHistory(
  input: QueryCiHistoryInput,
  deps: {
    runPostHogQuery?: PostHogQueryRunner;
    runGhApiText?: GhApiRunner;
  } = {}
): Promise<QueryCiHistoryOutput> {
  const runPostHogQuery = deps.runPostHogQuery ?? callPostHogTool;
  const ghRunner = deps.runGhApiText ?? runGhApiText;

  if (input.queryType === "job_history") {
    if (!input.jobName) {
      throw new Error("jobName is required for queryType=job_history");
    }

    return {
      queryType: "job_history",
      repo: input.repo,
      result: await checkJobHistory(
        {
          repo: input.repo,
          jobName: input.jobName,
          branch: input.branch,
          workflowName: input.workflowName,
          excludeRunId: input.excludeRunId,
          maxRuns: input.maxRuns,
          daysBack: input.daysBack,
        },
        runPostHogQuery as JobHistoryPostHogRunner
      ),
    };
  }

  if (input.queryType === "error_history") {
    if (!input.jobName || !input.currentErrors || input.currentRunId == null) {
      throw new Error("jobName, currentErrors, and currentRunId are required for queryType=error_history");
    }

    return {
      queryType: "error_history",
      repo: input.repo,
      jobName: input.jobName,
      result: await checkErrorHistory(
        {
          repo: input.repo,
          jobName: input.jobName,
          currentErrors: input.currentErrors,
          currentRunId: input.currentRunId,
          maxRuns: input.maxRuns,
          daysBack: input.daysBack,
          historyProvider: "auto",
        },
        ghRunner,
        runPostHogQuery as ErrorHistoryPostHogRunner
      ),
    };
  }

  requirePostHogApiKey();

  if (input.queryType === "recent_failures") {
    const failures = await queryRecentFailures(input, runPostHogQuery);
    return {
      queryType: "recent_failures",
      repo: input.repo,
      count: failures.length,
      failures,
      summary:
        failures.length > 0
          ? `${failures.length} recent failure(s) found for ${input.repo}.`
          : `No recent failures found for ${input.repo}.`,
    };
  }

  if (input.queryType === "last_green") {
    if (!input.jobName) {
      throw new Error("jobName is required for queryType=last_green");
    }

    const lastGreen = await queryLastGreen(input, runPostHogQuery);
    return {
      queryType: "last_green",
      repo: input.repo,
      jobName: input.jobName,
      branch: input.branch,
      lastGreen,
      summary: lastGreen?.last_green_sha
        ? `Last green SHA for ${input.jobName} is ${String(lastGreen.last_green_sha).slice(0, 12)}.`
        : `No prior green run found for ${input.jobName}.`,
    };
  }

  throw new Error(`Unsupported queryType: ${input.queryType}`);
}

async function queryRecentFailures(
  input: QueryCiHistoryInput,
  runPostHogQuery: PostHogQueryRunner
): Promise<RecentFailureRow[]> {
  const hoursBack = input.hoursBack ?? 24;
  const limit = input.limit ?? 10;
  const repoVariants = buildRepoVariants(input.repo);

  const clauses = [
    "event = 'ci-metrics-job'",
    "properties.conclusion = 'failure'",
    `coalesce(properties.repository, properties.repo) IN (${repoVariants.map((value) => `'${escapeHogqlString(value)}'`).join(", ")})`,
    `timestamp >= now() - INTERVAL ${hoursBack} HOUR`,
  ];

  if (input.branch) {
    clauses.push(`properties.ref = '${escapeHogqlString(input.branch)}'`);
  }

  if (input.workflowName) {
    clauses.push(`properties.workflow = '${escapeHogqlString(input.workflowName)}'`);
  }

  const result = await runPostHogQuery({
    tool: "query-run",
    args: {
      query: {
        kind: "HogQLQuery",
        query: [
          "SELECT",
          "  properties.runId AS run_id,",
          "  properties.name AS job_name,",
          "  properties.sha AS sha,",
          "  properties.ref AS branch,",
          "  coalesce(properties.repository, properties.repo) AS repo,",
          "  properties.conclusion AS conclusion,",
          "  timestamp AS timestamp",
          "FROM events",
          `WHERE ${clauses.join("\n  AND ")}`,
          "ORDER BY timestamp DESC",
          `LIMIT ${limit}`,
        ].join("\n"),
      },
    },
  });

  return extractRowsFromQueryResult<RecentFailureRow>(result);
}

async function queryLastGreen(
  input: QueryCiHistoryInput,
  runPostHogQuery: PostHogQueryRunner
): Promise<LastGreenRow | null> {
  const repoVariants = buildRepoVariants(input.repo);
  const clauses = [
    "event = 'ci-metrics-job'",
    "properties.conclusion = 'success'",
    `coalesce(properties.repository, properties.repo) IN (${repoVariants.map((value) => `'${escapeHogqlString(value)}'`).join(", ")})`,
    `properties.name = '${escapeHogqlString(input.jobName ?? "")}'`,
  ];

  if (input.branch) {
    clauses.push(`properties.ref = '${escapeHogqlString(input.branch)}'`);
  }

  if (input.workflowName) {
    clauses.push(`properties.workflow = '${escapeHogqlString(input.workflowName)}'`);
  }

  if (input.failureTimestamp) {
    clauses.push(`timestamp < '${escapeHogqlString(input.failureTimestamp)}'`);
  }

  if (input.excludeRunId != null) {
    clauses.push(`toString(properties.runId) != '${escapeHogqlString(String(input.excludeRunId))}'`);
  }

  const result = await runPostHogQuery({
    tool: "query-run",
    args: {
      query: {
        kind: "HogQLQuery",
        query: [
          "SELECT",
          "  properties.sha AS last_green_sha,",
          "  timestamp AS timestamp",
          "FROM events",
          `WHERE ${clauses.join("\n  AND ")}`,
          "ORDER BY timestamp DESC",
          "LIMIT 1",
        ].join("\n"),
      },
    },
  });

  return extractRowsFromQueryResult<LastGreenRow>(result)[0] ?? null;
}

function requirePostHogApiKey(): void {
  if (!process.env.POSTHOG_API_KEY) {
    throw new Error("POSTHOG_API_KEY is required to query CI history from PostHog.");
  }
}

function extractRowsFromQueryResult<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return result as T[];
  }

  if (typeof result === "string") {
    const trimmed = result.trim();
    if (!trimmed) return [];
    try {
      return extractRowsFromQueryResult<T>(JSON.parse(trimmed));
    } catch {
      return [];
    }
  }

  if (!result || typeof result !== "object") {
    return [];
  }

  const maybeContent = (result as { content?: Array<{ text?: string }> }).content;
  if (Array.isArray(maybeContent) && maybeContent.length > 0) {
    return maybeContent.flatMap((entry) => extractRowsFromQueryResult<T>(entry.text ?? ""));
  }

  const maybeResults = (result as { results?: unknown }).results;
  if (Array.isArray(maybeResults) && maybeResults.every((row) => !Array.isArray(row))) {
    return maybeResults as T[];
  }

  const maybeColumns = (result as { columns?: unknown }).columns;
  if (Array.isArray(maybeColumns) && Array.isArray(maybeResults) && maybeResults.every(Array.isArray)) {
    return (maybeResults as unknown[][]).map((row) => {
      const obj: Record<string, unknown> = {};
      for (let i = 0; i < maybeColumns.length; i++) {
        obj[String(maybeColumns[i])] = row[i];
      }
      return obj as T;
    });
  }

  const maybeData = (result as { data?: unknown }).data;
  if (maybeData) {
    return extractRowsFromQueryResult<T>(maybeData);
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
