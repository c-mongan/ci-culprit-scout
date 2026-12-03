#!/usr/bin/env bun
/**
 * Best-effort recorder for agent-investigation triage results.
 * Reads a final structured triage result from stdin and records
 * a `ci-failure-analysis` event to PostHog when configured.
 *
 * This script must never make triage itself fail just because PostHog is
 * unavailable. Invalid input is still an error; recording failures are not.
 *
 * Usage:
 *   echo '{"repo":"owner/repo","runId":"123","classification":"infra","confidence":"high","summary":"...","failedJobs":[...],"errors":[...],"suggestedAction":"..."}' \
 *     | bun run record-triage-to-posthog.ts
 */

import type { TriageReport } from "../../../../src/report/formatter";
import {
  sendCapturePayload,
  type TriageEvent,
} from "../../../../src/posthog/recorder";
import { createErrorSignature } from "../../../../src/utils/error-signature";

export interface RecordTriageToPostHogInput extends TriageReport {
  jobName?: string;
  headSha?: string;
  branch?: string;
  workflowName?: string;
  provider?: string;
  durationMs?: number;
  triageVersion?: string;
  culpritSha?: string;
  culpritAuthor?: string;
  matchedCategories?: string[];
  signalCount?: number;
  unmatchedCount?: number;
  fixSuggestion?: string;
  htmlUrl?: string;
  totalJobCount?: number;
  failedJobCount?: number;
  errorCount?: number;
  investigationDurationMs?: number;
  logSource?: "posthog" | "github";
}

export interface RecordTriageToPostHogResult {
  recorded: boolean;
  skipped: boolean;
  reason?: string;
  status?: number;
  event?: TriageEvent;
}

export interface RecordTriageDeps {
  sendCapturePayloadFn?: typeof sendCapturePayload;
}

if (import.meta.main) {
  try {
    const input = JSON.parse(await Bun.stdin.text()) as RecordTriageToPostHogInput;
    validateInput(input);
    const result = await recordTriageToPostHog(input);
    console.log(JSON.stringify(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ error: message }));
    process.exit(1);
  }
}

export async function recordTriageToPostHog(
  input: RecordTriageToPostHogInput,
  deps: RecordTriageDeps = {}
): Promise<RecordTriageToPostHogResult> {
  validateInput(input);

  const projectToken = process.env.POSTHOG_PROJECT_TOKEN;
  const jobName = input.jobName ?? input.failedJobs[0]?.name ?? "unknown-job";
  const event = buildTriageEvent(input, jobName);

  if (!projectToken) {
    return {
      recorded: false,
      skipped: true,
      reason: "POSTHOG_PROJECT_TOKEN is not configured.",
      event,
    };
  }

  try {
    const response = await (deps.sendCapturePayloadFn ?? sendCapturePayload)(
      event,
      projectToken
    );

    return {
      recorded: true,
      skipped: false,
      status: response.status,
      event,
    };
  } catch (error) {
    return {
      recorded: false,
      skipped: true,
      reason: error instanceof Error ? error.message : String(error),
      event,
    };
  }
}

export function buildTriageEvent(
  input: RecordTriageToPostHogInput,
  jobName: string
): TriageEvent {
  const firstSuspect = input.suspects?.[0];
  const primaryError = input.primaryError?.message?.trim()
    ? input.primaryError
    : input.errors[0];
  const matchedCategories = input.matchedCategories
    ?? [...new Set(input.errors.map((error) => error.category).filter(Boolean) as string[])];

  return {
    repo: input.repo,
    runId: input.runId,
    jobName,
    classification: input.classification,
    confidence: input.confidence,
    headSha: input.headSha,
    branch: input.branch,
    workflowName: input.workflowName,
    provider: input.provider ?? "github-actions",
    culpritSha: input.culpritSha ?? firstSuspect?.sha,
    culpritAuthor: input.culpritAuthor ?? firstSuspect?.author,
    errorSignatures: unique(input.errors.map((error) => createErrorSignature(error.message))),
    durationMs: input.durationMs ?? 0,
    failedStepCount: input.failedJobs.length,
    suspectCount: input.suspects?.length ?? 0,
    matchedCategories,
    suggestedAction: input.suggestedAction,
    triageVersion: input.triageVersion ?? "agent-v1",
    signalCount: input.signalCount,
    unmatchedCount: input.unmatchedCount,
    fixSuggestion: input.fixSuggestion,
    htmlUrl: input.htmlUrl,
    totalJobCount: input.totalJobCount,
    failedJobCount: input.failedJobCount,
    errorCount: input.errorCount ?? input.errors.length,
    investigationDurationMs: input.investigationDurationMs,
    logSource: input.logSource,
    primaryErrorMessage: primaryError?.message,
    primaryErrorSignature: primaryError?.message
      ? createErrorSignature(primaryError.message)
      : undefined,
    primaryErrorCategory: primaryError?.category,
    primaryErrorReason: input.primaryError?.reason,
  };
}

function validateInput(input: Partial<RecordTriageToPostHogInput>): asserts input is RecordTriageToPostHogInput {
  if (!input.repo || !input.runId || !input.classification || !input.confidence) {
    throw new Error("Missing required fields: repo, runId, classification, confidence");
  }

  if (!Array.isArray(input.failedJobs) || !Array.isArray(input.errors)) {
    throw new Error("Missing required arrays: failedJobs, errors");
  }

  if (typeof input.suggestedAction !== "string" || input.suggestedAction.trim() === "") {
    throw new Error("Missing required field: suggestedAction");
  }

  if (typeof input.summary !== "string" || input.summary.trim() === "") {
    throw new Error("Missing required field: summary");
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
