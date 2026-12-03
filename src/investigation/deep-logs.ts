/**
 * Deep logs — fetches full untruncated CI job logs, extracts step structure,
 * collects infra signals, and provides rich context for LLM reasoning.
 *
 * Output: JSON with per-job step structure, error data, and infra signals.
 */

import { extractLogStructure } from "../extractors/log-structure";
import { extractInfraSignals } from "../extractors/infra-signals";
import { createErrorSignature } from "../utils/error-signature";
import { sendLogsPayload, type CIJobLogEvent } from "../posthog/logs";
import { shipErrorsToPostHogBestEffort, type CIErrorEvent, type CIErrorContext } from "../posthog/errors";
import { callPostHogTool } from "./posthog-query";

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
export type PostHogQueryRunner = (request: {
  tool: string;
  args: Record<string, unknown>;
}) => Promise<unknown>;

interface JobInfo {
  id: number;
  name: string;
  conclusion: string;
  started_at: string;
  completed_at: string;
}

export interface DeepLogsJobResult {
  jobId: number;
  jobName: string;
  started: string;
  completed: string;
  logSource: "posthog" | "github";
  summary: string;
  logLines: number;
  failedSteps: Array<{ name: string; exitCode: number | null; output: string }>;
  errors: Array<{
    message: string;
    signature: string;
    filePaths: string[];
    context: string;
  }>;
  infraSignals: {
    matches: ReturnType<typeof extractInfraSignals>["matches"];
    unmatched: ReturnType<typeof extractInfraSignals>["unmatched"];
    patternsChecked: ReturnType<typeof extractInfraSignals>["patternsChecked"];
  };
}

export interface DeepLogsReport {
  runId: string;
  repo: string;
  failedJobs: number;
  totalErrors: number;
  infraPatternMatches: number;
  unmatchedErrors: number;
  jobs: DeepLogsJobResult[];
  note: string;
}

export interface DeepLogsNoJobsFound {
  error: string;
  runId: string;
}

export async function runDeepLogs(
  repo: string,
  runId: string,
  jobFilter?: string,
  runGhApi: GhApiRunner = runGhApiText,
  runPostHogQuery: PostHogQueryRunner = callPostHogTool
): Promise<DeepLogsReport | DeepLogsNoJobsFound> {
  // Fetch run-level metadata for log enrichment (best-effort, non-blocking)
  const runMeta = await fetchRunMetaBestEffort(repo, runId, runGhApi);

  const jobsResult = await runGhApi([
    "gh",
    "api",
    `repos/${repo}/actions/runs/${runId}/jobs`,
    "--jq",
    `.jobs[] | select(.conclusion == "failure") | {id, name, conclusion, started_at, completed_at}`,
  ]);

  ensureGhSuccess(jobsResult, [
    "gh",
    "api",
    `repos/${repo}/actions/runs/${runId}/jobs`,
    "--jq",
    `.jobs[] | select(.conclusion == "failure") | {id, name, conclusion, started_at, completed_at}`,
  ]);

  const jobs = parseJobs(jobsResult.stdout, jobFilter);

  if (jobs.length === 0) {
    return { error: "No failed jobs found", runId };
  }

  const results = await Promise.all(
    jobs.map(async (job) => {
      const logPayload = await fetchJobLog(
        repo,
        runId,
        job.id,
        runGhApi,
        runPostHogQuery,
        { name: job.name, started_at: job.started_at, completed_at: job.completed_at },
        runMeta
      );

      const structure = extractLogStructure(logPayload.content);
      const errorMessages = structure.errors.map((error) => error.message);
      const infraSignals = extractInfraSignals(errorMessages);

      return {
        jobId: job.id,
        jobName: job.name,
        started: job.started_at,
        completed: job.completed_at,
        logSource: logPayload.source,
        summary: structure.summary,
        logLines: structure.rawLineCount,
        failedSteps: structure.failedSteps.map((step) => ({
          name: step.name,
          exitCode: step.exitCode,
          output: step.output,
        })),
        errors: structure.errors.map((error) => ({
          message: error.message,
          signature: createErrorSignature(error.message),
          filePaths: error.filePaths,
          context: error.context,
        })),
        infraSignals: {
          matches: infraSignals.matches,
          unmatched: infraSignals.unmatched,
          patternsChecked: infraSignals.patternsChecked,
        },
      };
    })
  );

  const allErrors = results.flatMap((result) => result.errors);
  const allInfraMatches = results.flatMap((result) => result.infraSignals.matches);
  const allUnmatched = results.flatMap((result) => result.infraSignals.unmatched);

  // Best-effort: ship extracted errors to PostHog Error Tracking for
  // automatic grouping, stack traces, and alerting. Fire-and-forget.
  shipErrorsToPostHogBestEffort_allJobs(results, repo, runId, runMeta);

  return {
    runId,
    repo,
    failedJobs: results.length,
    totalErrors: allErrors.length,
    infraPatternMatches: allInfraMatches.length,
    unmatchedErrors: allUnmatched.length,
    jobs: results,
    note:
      allUnmatched.length > 0
        ? `${allUnmatched.length} error(s) need your reasoning — they didn't match known infra patterns.`
        : "All errors matched known infra patterns.",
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

interface PostHogQueryResponse {
  results?: unknown[][];
}

async function fetchJobLog(
  repo: string,
  runId: string,
  jobId: number,
  runGhApi: GhApiRunner,
  runPostHogQuery: PostHogQueryRunner,
  jobMeta?: { name: string; started_at: string; completed_at: string },
  runMeta?: RunMeta
): Promise<{ source: "posthog" | "github"; content: string }> {
  if (process.env.POSTHOG_API_KEY) {
    try {
      const posthogLog = await fetchJobLogFromPostHog(
        repo,
        runId,
        jobId,
        runPostHogQuery
      );

      if (posthogLog) {
        return { source: "posthog", content: posthogLog };
      }
    } catch {
      // Fall back to GitHub logs when PostHog logs are unavailable or query fails.
    }
  }

  const command = [
    "gh",
    "api",
    `repos/${repo}/actions/jobs/${jobId}/logs`,
  ];
  const logResult = await runGhApi(command);
  ensureGhSuccess(logResult, command);

  // Best-effort: ship the log to PostHog so future investigations can read from
  // PostHog Logs instead of the GitHub API (faster, persists beyond 90 days).
  shipLogToPostHogBestEffort(repo, runId, jobId, logResult.stdout, jobMeta, runMeta);

  return { source: "github", content: logResult.stdout };
}

interface RunMeta {
  headSha?: string;
  branch?: string;
  workflowName?: string;
  actor?: string;
  eventName?: string;
  runAttempt?: number;
  htmlUrl?: string;
}

/**
 * Fetch run-level metadata for log enrichment. Best-effort — returns
 * empty object if the API call fails.
 */
async function fetchRunMetaBestEffort(
  repo: string,
  runId: string,
  runGhApi: GhApiRunner
): Promise<RunMeta> {
  try {
    const result = await runGhApi([
      "gh", "api", `repos/${repo}/actions/runs/${runId}`,
      "--jq", "{head_sha, head_branch, name, actor: .actor.login, event, run_attempt, html_url}",
    ]);
    if (result.exitCode !== 0) return {};
    const parsed = JSON.parse(result.stdout);
    return {
      headSha: parsed.head_sha,
      branch: parsed.head_branch,
      workflowName: parsed.name,
      actor: parsed.actor,
      eventName: parsed.event,
      runAttempt: parsed.run_attempt,
      htmlUrl: parsed.html_url,
    };
  } catch {
    return {};
  }
}

/**
 * Ship a job log to PostHog Logs via OTLP. Best-effort: never throws,
 * never blocks the investigation. Fires and forgets.
 *
 * Includes all available metadata so logs are richly queryable in
 * PostHog Log Explorer — branch, SHA, workflow, actor, run URL, etc.
 */
function shipLogToPostHogBestEffort(
  repo: string,
  runId: string,
  jobId: number,
  logContent: string,
  jobMeta?: { name: string; started_at: string; completed_at: string },
  runMeta?: RunMeta
): void {
  const token = process.env.POSTHOG_PROJECT_TOKEN;
  if (!token) return;

  const event: CIJobLogEvent = {
    repo,
    runId: String(runId),
    runAttempt: runMeta?.runAttempt,
    jobId: String(jobId),
    jobName: jobMeta?.name ?? `job-${jobId}`,
    log: logContent,
    headSha: runMeta?.headSha,
    branch: runMeta?.branch,
    workflowName: runMeta?.workflowName,
    actor: runMeta?.actor,
    eventName: runMeta?.eventName,
    startedAt: jobMeta?.started_at,
    completedAt: jobMeta?.completed_at,
  };

  // Fire and forget — don't await, don't block, don't throw
  sendLogsPayload(event, token).catch(() => {});
}

/**
 * Ship extracted errors from all jobs to PostHog Error Tracking.
 * Best-effort: never throws, never blocks. Fires and forgets.
 */
function shipErrorsToPostHogBestEffort_allJobs(
  results: DeepLogsJobResult[],
  repo: string,
  runId: string,
  runMeta?: RunMeta
): void {
  const token = process.env.POSTHOG_PROJECT_TOKEN;
  if (!token) return;

  for (const job of results) {
    if (job.errors.length === 0) continue;

    const ciContext: CIErrorContext = {
      repo,
      runId,
      jobName: job.jobName,
      jobId: job.jobId,
      branch: runMeta?.branch,
      headSha: runMeta?.headSha,
      workflowName: runMeta?.workflowName,
    };

    const errorEvents: CIErrorEvent[] = job.errors.map((err) => ({
      message: err.message,
      signature: err.signature,
      filePaths: err.filePaths,
      context: err.context,
    }));

    shipErrorsToPostHogBestEffort(errorEvents, ciContext, token);
  }
}

async function fetchJobLogFromPostHog(
  repo: string,
  runId: string,
  jobId: number,
  runPostHogQuery: PostHogQueryRunner
): Promise<string | null> {
  const escapedRepo = escapeHogqlString(repo);
  const query = [
    "SELECT body, attributes",
    "FROM logs",
    `WHERE service_name = '${escapedRepo}'`,
    "ORDER BY timestamp DESC",
    "LIMIT 100",
  ].join("\n");

  const result = await runPostHogQuery({
    tool: "query-run",
    args: {
      query: {
        kind: "HogQLQuery",
        query,
      },
    },
  });

  const rows = (result as PostHogQueryResponse)?.results ?? [];
  for (const row of rows) {
    const body = row?.[0];
    const attributes = row?.[1];

    if (
      typeof body === "string" &&
      body.length > 0 &&
      hasMatchingLogAttributes(attributes, runId, jobId)
    ) {
      return body;
    }
  }

  return null;
}

function escapeHogqlString(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

function hasMatchingLogAttributes(
  attributes: unknown,
  runId: string,
  jobId: number
): boolean {
  if (!attributes || typeof attributes !== "object") {
    return false;
  }

  const record = attributes as Record<string, unknown>;
  return record["ci.run_id"] === runId && record["ci.job_id"] === String(jobId);
}

function parseJobs(raw: string, jobFilter?: string): JobInfo[] {
  return raw
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as JobInfo;
      } catch (error) {
        throw new Error(`Unable to parse GitHub jobs payload: ${(error as Error).message}`);
      }
    })
    .filter((job) => !jobFilter || job.name.toLowerCase().includes(jobFilter.toLowerCase()));
}

function ensureGhSuccess(result: GhCommandResult, command: string[]): void {
  if (result.exitCode !== 0) {
    throw new GhCliError({
      command,
      exitCode: result.exitCode,
      stderr: result.stderr,
      kind: classifyGhFailure(result.stderr),
    });
  }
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

export function stringifyGhError(error: unknown): string {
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
