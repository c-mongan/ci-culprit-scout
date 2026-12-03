#!/usr/bin/env bun
/**
 * Auto-triage a failed GitHub Actions run and emit `ci-failure-analysis`
 * events to PostHog. This is deterministic and intended for GitHub Action
 * workflow automation — no LLM calls are involved.
 *
 * Called by: .github/examples/posthog-ci-memory.yml
 * Triage version: baseline-v1
 *
 * Usage:
 *   echo '{"repo":"owner/repo","runId":12345}' \
 *     | bun run scripts/ci/auto-triage-to-posthog.ts
 */

import { buildAutoTriageDecision } from "../../src/classifiers/auto-triage";
import {
  sendCapturePayload,
  type TriageEvent,
} from "../../src/posthog/recorder";
import {
  runDeepLogs,
  type GhApiRunner,
} from "../../src/investigation/deep-logs";
import {
  collectIntermittentSignals,
  type PostHogQueryRunner,
} from "../../src/investigation/collect-intermittent-signals";
import { callPostHogTool } from "../../src/investigation/posthog-query";

export interface AutoTriageToPostHogInput {
  repo: string;
  runId: number | string;
  branch?: string;
  workflowName?: string;
  headSha?: string;
  provider?: string;
  triageVersion?: string;
  jobNameFilter?: string;
  dryRun?: boolean;
}

export interface AutoTriageCapturedJob {
  jobName: string;
  classification: TriageEvent["classification"];
  confidence: TriageEvent["confidence"];
  logSource: "posthog" | "github";
  errorCount: number;
  captureStatus?: number;
  event: TriageEvent;
}

export interface AutoTriageToPostHogResult {
  repo: string;
  runId: string;
  jobsCaptured: number;
  dryRun: boolean;
  jobs: AutoTriageCapturedJob[];
}

interface RunMetadata {
  headSha?: string;
  branch?: string;
  workflowName?: string;
}

type RunMetadataFetcher = (
  repo: string,
  runId: string
) => Promise<RunMetadata>;

export interface AutoTriageDeps {
  runDeepLogsFn?: typeof runDeepLogs;
  collectIntermittentSignalsFn?: typeof collectIntermittentSignals;
  sendCapturePayloadFn?: typeof sendCapturePayload;
  runPostHogQuery?: PostHogQueryRunner;
  runGhApiText?: GhApiRunner;
  fetchRunMetadata?: RunMetadataFetcher;
}

if (import.meta.main) {
  const raw = await Bun.stdin.text();
  let input: AutoTriageToPostHogInput;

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
    const result = await autoTriageToPostHog(input);
    console.log(JSON.stringify(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ error: message }));
    process.exit(1);
  }
}

export async function autoTriageToPostHog(
  input: AutoTriageToPostHogInput,
  deps: AutoTriageDeps = {}
): Promise<AutoTriageToPostHogResult> {
  const runId = String(input.runId);
  const provider = input.provider ?? "github-actions";
  const triageVersion = input.triageVersion ?? "baseline-v1";

  const report = await (deps.runDeepLogsFn ?? runDeepLogs)(
    input.repo,
    runId,
    input.jobNameFilter,
    deps.runGhApiText,
    deps.runPostHogQuery ?? callPostHogTool
  );

  if ("error" in report) {
    throw new Error(report.error);
  }

  const metadata = await resolveRunMetadata(input, runId, deps.fetchRunMetadata);
  const jobs: AutoTriageCapturedJob[] = [];
  const projectToken = process.env.POSTHOG_PROJECT_TOKEN;

  if (!input.dryRun && !projectToken) {
    throw new Error("POSTHOG_PROJECT_TOKEN is required to capture ci-failure-analysis events.");
  }

  for (const job of report.jobs) {
    const intermittent = await (deps.collectIntermittentSignalsFn ?? collectIntermittentSignals)(
      {
        repo: input.repo,
        runId: Number(runId),
        jobName: job.jobName,
        currentErrors: job.errors.map((error) => error.message),
        branch: input.branch ?? metadata.branch,
        workflowName: input.workflowName ?? metadata.workflowName,
      },
      {
        runGhApiText: deps.runGhApiText,
        runPostHogQuery: deps.runPostHogQuery ?? callPostHogTool,
      }
    );

    const decision = buildAutoTriageDecision({
      errorMessages: job.errors.map((error) => error.message),
      infraMatches: job.infraSignals.matches,
      failedStepCount: job.failedSteps.length,
      durationMs: calculateDurationMs(job.started, job.completed),
      intermittentEvidence: intermittent.summary.intermittentEvidence,
      codeBreakEvidence: intermittent.summary.codeBreakEvidence,
      confidenceHint: intermittent.summary.confidenceHint,
      retrySignal: intermittent.retry.signal,
    });

    const event: TriageEvent = {
      repo: input.repo,
      runId,
      jobName: job.jobName,
      classification: decision.classification,
      confidence: decision.confidence,
      headSha: input.headSha ?? metadata.headSha,
      branch: input.branch ?? metadata.branch,
      workflowName: input.workflowName ?? metadata.workflowName,
      provider,
      infraCategory: decision.infraCategory,
      errorSignatures: unique(job.errors.map((error) => error.signature)),
      durationMs: calculateDurationMs(job.started, job.completed),
      failedStepCount: job.failedSteps.length,
      matchedCategories: decision.matchedCategories,
      suggestedAction: decision.suggestedAction,
      triageVersion,
      signalCount: decision.signalCount,
      unmatchedCount: decision.unmatchedCount,
      fixSuggestion: decision.fixSuggestion,
    };

    let captureStatus: number | undefined;
    if (!input.dryRun) {
      const response = await (deps.sendCapturePayloadFn ?? sendCapturePayload)(
        event,
        projectToken!
      );
      captureStatus = response.status;
    }

    jobs.push({
      jobName: job.jobName,
      classification: event.classification,
      confidence: event.confidence,
      logSource: job.logSource,
      errorCount: job.errors.length,
      captureStatus,
      event,
    });
  }

  return {
    repo: input.repo,
    runId,
    jobsCaptured: jobs.length,
    dryRun: Boolean(input.dryRun),
    jobs,
  };
}

async function resolveRunMetadata(
  input: AutoTriageToPostHogInput,
  runId: string,
  fetcher?: RunMetadataFetcher
): Promise<RunMetadata> {
  if (input.headSha && input.branch && input.workflowName) {
    return {
      headSha: input.headSha,
      branch: input.branch,
      workflowName: input.workflowName,
    };
  }

  const metadata = await (fetcher ?? fetchRunMetadata)(input.repo, runId);
  return {
    headSha: input.headSha ?? metadata.headSha,
    branch: input.branch ?? metadata.branch,
    workflowName: input.workflowName ?? metadata.workflowName,
  };
}

async function fetchRunMetadata(repo: string, runId: string): Promise<RunMetadata> {
  const proc = Bun.spawn(["gh", "api", `repos/${repo}/actions/runs/${runId}`], {
    stdout: "pipe",
    stderr: "pipe",
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (exitCode !== 0) {
    throw new Error(`Unable to fetch run metadata: ${stderr.trim()}`);
  }

  const parsed = JSON.parse(stdout) as {
    head_sha?: string;
    head_branch?: string;
    name?: string;
  };

  return {
    headSha: parsed.head_sha,
    branch: parsed.head_branch,
    workflowName: parsed.name,
  };
}

function calculateDurationMs(startedAt?: string, completedAt?: string): number {
  const start = startedAt ? Date.parse(startedAt) : NaN;
  const end = completedAt ? Date.parse(completedAt) : NaN;
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
    return 0;
  }
  return end - start;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
