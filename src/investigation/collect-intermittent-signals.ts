/**
 * Collect intermittent-vs-code-break evidence in one place.
 * Combines:
 * - retry outcome on the same SHA
 * - recurring error signatures across runs
 * - PostHog ci-metrics-job history for the specific job
 */

import {
  checkErrorHistory,
  type CheckErrorHistoryInput,
  type CheckErrorHistoryOutput,
} from "./check-error-history";
import {
  checkJobHistory,
  type CheckJobHistoryInput,
  type CheckJobHistoryOutput,
} from "./check-job-history";
import {
  checkRetry,
  type CheckRetryInput,
  type CheckRetryOutput,
  type GhApiJsonRunner,
} from "./check-retry";
import type { GhApiRunner } from "./deep-logs";
import { callPostHogTool } from "./posthog-query";

export interface CollectIntermittentSignalsInput {
  repo: string;
  runId: number;
  jobName: string;
  currentErrors: string[];
  branch?: string;
  workflowName?: string;
  maxHistoricalRuns?: number;
  daysBack?: number;
  historyProvider?: "auto" | "github" | "posthog";
}

export interface CollectIntermittentSignalsOutput {
  retry: CheckRetryOutput;
  errorHistory: CheckErrorHistoryOutput;
  jobHistory: CheckJobHistoryOutput | null;
  summary: {
    intermittentEvidence: string[];
    codeBreakEvidence: string[];
    confidenceHint:
      | "strongly_intermittent"
      | "lean_intermittent"
      | "mixed"
      | "lean_code_break"
      | "insufficient_data";
    recommendRetry: boolean;
    notes: string[];
  };
}

export type PostHogQueryRunner = (request: {
  tool: string;
  args: Record<string, unknown>;
}) => Promise<unknown>;

export async function collectIntermittentSignals(
  input: CollectIntermittentSignalsInput,
  deps: {
    runGhApiText?: GhApiRunner;
    runGhApiJson?: GhApiJsonRunner;
    runPostHogQuery?: PostHogQueryRunner;
  } = {}
): Promise<CollectIntermittentSignalsOutput> {
  const runPostHogQuery = deps.runPostHogQuery ?? callPostHogTool;

  const retryPromise = checkRetry(
    {
      repo: input.repo,
      runId: input.runId,
    } satisfies CheckRetryInput,
    deps.runGhApiJson
  );

  const errorHistoryPromise = checkErrorHistory(
    {
      repo: input.repo,
      jobName: input.jobName,
      currentErrors: input.currentErrors,
      currentRunId: input.runId,
      maxRuns: input.maxHistoricalRuns,
      historyProvider: input.historyProvider ?? "auto",
      daysBack: input.daysBack,
    } satisfies CheckErrorHistoryInput,
    deps.runGhApiText,
    runPostHogQuery
  );

  const shouldQueryJobHistory = (input.historyProvider ?? "auto") !== "github" && Boolean(process.env.POSTHOG_API_KEY);
  const jobHistoryPromise = shouldQueryJobHistory
    ? checkJobHistory(
        {
          repo: input.repo,
          jobName: input.jobName,
          branch: input.branch,
          workflowName: input.workflowName,
          excludeRunId: input.runId,
          maxRuns: input.maxHistoricalRuns,
          daysBack: input.daysBack,
        } satisfies CheckJobHistoryInput,
        runPostHogQuery
      ).catch(() => null)
    : Promise.resolve<CheckJobHistoryOutput | null>(null);

  const [retry, errorHistory, jobHistory] = await Promise.all([
    retryPromise,
    errorHistoryPromise,
    jobHistoryPromise,
  ]);

  return {
    retry,
    errorHistory,
    jobHistory,
    summary: summarizeSignals(retry, errorHistory, jobHistory),
  };
}

function summarizeSignals(
  retry: CheckRetryOutput,
  errorHistory: CheckErrorHistoryOutput,
  jobHistory: CheckJobHistoryOutput | null
): CollectIntermittentSignalsOutput["summary"] {
  const intermittentEvidence: string[] = [];
  const codeBreakEvidence: string[] = [];
  const notes: string[] = [];
  let strongIntermittentEvidence = false;

  if (retry.signal === "PROVEN_INTERMITTENT") {
    intermittentEvidence.push("Same SHA passed on retry after a failed attempt.");
    strongIntermittentEvidence = true;
  } else if (retry.signal === "PERSISTENT_FAILURE") {
    codeBreakEvidence.push("Retry on the same SHA failed again, so the break is persistent.");
  } else if (retry.signal === "INSUFFICIENT_DATA") {
    notes.push("Retry history exists but could not be fully resolved.");
  }

  if (errorHistory.summary.recurringCount > 0) {
    intermittentEvidence.push(
      `${errorHistory.summary.recurringCount} current error signature(s) also appear in historical runs.`
    );
  }
  if (errorHistory.summary.newCount > 0) {
    codeBreakEvidence.push(
      `${errorHistory.summary.newCount} current error signature(s) are new in recent history.`
    );
  }
  if (errorHistory.summary.historySource === "none") {
    notes.push("No recurring error-signature history was available.");
  }

  if (jobHistory) {
    if (jobHistory.signal.likelyIntermittent) {
      intermittentEvidence.push(
        `Job history is mixed enough to support intermittent behavior (${jobHistory.signal.failureRatePct}% failure rate across ${jobHistory.signal.sampleSize} runs).`
      );
      strongIntermittentEvidence = true;
    } else if (jobHistory.signal.currentStreak.type === "failure" && jobHistory.signal.currentStreak.length >= 3) {
      codeBreakEvidence.push(
        `Job is on a ${jobHistory.signal.currentStreak.length}-run failure streak.`
      );
    } else if (jobHistory.signal.failures === 0) {
      codeBreakEvidence.push("This job was stable green before the current failure window.");
    } else if (jobHistory.signal.mixedHistory) {
      notes.push(
        `Job history is mixed (${jobHistory.signal.successes} successes, ${jobHistory.signal.failures} failures), but not strong enough to prove flakiness.`
      );
    }
  } else {
    notes.push("Job-history signal unavailable; falling back to retry and error history only.");
  }

  const confidenceHint = classifySummary(
    intermittentEvidence.length,
    codeBreakEvidence.length,
    retry.signal,
    strongIntermittentEvidence
  );
  const recommendRetry =
    retry.signal !== "PROVEN_INTERMITTENT" &&
    (confidenceHint === "strongly_intermittent" ||
      confidenceHint === "lean_intermittent" ||
      confidenceHint === "mixed");

  return {
    intermittentEvidence,
    codeBreakEvidence,
    confidenceHint,
    recommendRetry,
    notes,
  };
}

function classifySummary(
  intermittentCount: number,
  codeBreakCount: number,
  retrySignal: CheckRetryOutput["signal"],
  strongIntermittentEvidence: boolean
): CollectIntermittentSignalsOutput["summary"]["confidenceHint"] {
  if (retrySignal === "PROVEN_INTERMITTENT") {
    return "strongly_intermittent";
  }
  if (intermittentCount === 0 && codeBreakCount === 0) {
    return "insufficient_data";
  }
  if (strongIntermittentEvidence && codeBreakCount === 0) {
    return "strongly_intermittent";
  }
  if (intermittentCount > codeBreakCount) {
    return "lean_intermittent";
  }
  if (codeBreakCount > intermittentCount) {
    return "lean_code_break";
  }
  return "mixed";
}
