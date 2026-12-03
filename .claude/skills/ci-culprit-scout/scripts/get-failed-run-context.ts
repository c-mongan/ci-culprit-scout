#!/usr/bin/env bun
/**
 * High-level failed run context tool for agent-driven triage.
 * Wraps deep-logs and adds cross-job summary signals so the LLM
 * gets one investigation-oriented payload instead of raw plumbing.
 *
 * Usage:
 *   echo '{"repo":"owner/repo","runId":12345}' \
 *     | bun run .claude/skills/ci-culprit-scout/scripts/get-failed-run-context.ts
 */

import {
  runDeepLogs,
  type DeepLogsNoJobsFound,
  type DeepLogsReport,
  type GhApiRunner,
  type PostHogQueryRunner,
} from "./deep-logs";

export interface GetFailedRunContextInput {
  repo: string;
  runId: number | string;
  jobNameFilter?: string;
}

export interface GetFailedRunContextOutput {
  repo: string;
  runId: string;
  failedJobs: number;
  totalErrors: number;
  note: string;
  crossJobSummary: {
    singleJobFailure: boolean;
    allJobsSameError: boolean;
    mixedErrors: boolean;
    sharedErrorSignatures: string[];
    sharedErrorCount: number;
    recommendedHandling:
      | "focus_single_job"
      | "investigate_shared_root_cause"
      | "investigate_jobs_independently";
  };
  jobs: Array<{
    jobId: number;
    jobName: string;
    logSource: "posthog" | "github";
    summary: string;
    errorCount: number;
    errorSignatures: string[];
    failedSteps: DeepLogsReport["jobs"][number]["failedSteps"];
    errors: DeepLogsReport["jobs"][number]["errors"];
    infraSignals: DeepLogsReport["jobs"][number]["infraSignals"];
  }>;
}

export interface GetFailedRunContextDeps {
  runDeepLogsFn?: typeof runDeepLogs;
  runGhApiText?: GhApiRunner;
  runPostHogQuery?: PostHogQueryRunner;
}

if (import.meta.main) {
  const raw = await Bun.stdin.text();
  let input: GetFailedRunContextInput;

  try {
    input = JSON.parse(raw);
  } catch {
    console.error(JSON.stringify({ error: "Invalid JSON input. Expected: {repo, runId}" }));
    process.exit(1);
  }

  if (!input.repo || !input.runId) {
    console.error(JSON.stringify({ error: "Missing required fields: repo, runId" }));
    process.exit(1);
  }

  try {
    const result = await getFailedRunContext(input);
    console.log(JSON.stringify(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ error: message }));
    process.exit(1);
  }
}

export async function getFailedRunContext(
  input: GetFailedRunContextInput,
  deps: GetFailedRunContextDeps = {}
): Promise<GetFailedRunContextOutput | DeepLogsNoJobsFound> {
  const report = await (deps.runDeepLogsFn ?? runDeepLogs)(
    input.repo,
    String(input.runId),
    input.jobNameFilter,
    deps.runGhApiText,
    deps.runPostHogQuery
  );

  if ("error" in report) {
    return report;
  }

  const crossJobSummary = summarizeCrossJobSignals(report);

  return {
    repo: report.repo,
    runId: report.runId,
    failedJobs: report.failedJobs,
    totalErrors: report.totalErrors,
    note: report.note,
    crossJobSummary,
    jobs: report.jobs.map((job) => ({
      jobId: job.jobId,
      jobName: job.jobName,
      logSource: job.logSource,
      summary: job.summary,
      errorCount: job.errors.length,
      errorSignatures: unique(job.errors.map((error) => error.signature)),
      failedSteps: job.failedSteps,
      errors: job.errors,
      infraSignals: job.infraSignals,
    })),
  };
}

function summarizeCrossJobSignals(report: DeepLogsReport): GetFailedRunContextOutput["crossJobSummary"] {
  const signatureCounts = new Map<string, number>();

  for (const job of report.jobs) {
    const uniqueSignatures = unique(job.errors.map((error) => error.signature));
    for (const signature of uniqueSignatures) {
      signatureCounts.set(signature, (signatureCounts.get(signature) ?? 0) + 1);
    }
  }

  const sharedErrorSignatures = [...signatureCounts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([signature]) => signature);

  let allJobsSameError = false;
  if (report.jobs.length >= 2) {
    const reference = unique(report.jobs[0]?.errors.map((error) => error.signature) ?? []);
    allJobsSameError = report.jobs.every((job) => {
      const jobSignatures = unique(job.errors.map((error) => error.signature));
      return (
        jobSignatures.length === reference.length &&
        jobSignatures.every((signature) => reference.includes(signature))
      );
    });
  }

  const singleJobFailure = report.failedJobs === 1;
  const mixedErrors = report.failedJobs >= 2 && !allJobsSameError;

  return {
    singleJobFailure,
    allJobsSameError,
    mixedErrors,
    sharedErrorSignatures,
    sharedErrorCount: sharedErrorSignatures.length,
    recommendedHandling: singleJobFailure
      ? "focus_single_job"
      : allJobsSameError
        ? "investigate_shared_root_cause"
        : "investigate_jobs_independently",
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
