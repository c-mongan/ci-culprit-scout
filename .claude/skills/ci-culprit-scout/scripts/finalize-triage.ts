#!/usr/bin/env bun
/**
 * Finalize agent investigation output.
 * Reads final structured triage JSON from stdin, renders the markdown report,
 * and records a best-effort `ci-failure-analysis` event to PostHog when configured.
 *
 * Usage:
 *   echo '<json>' | bun run .claude/skills/ci-culprit-scout/scripts/finalize-triage.ts
 */

import { formatReport } from "../../../../src/report/formatter";
import {
  recordTriageToPostHog,
  type RecordTriageDeps,
  type RecordTriageToPostHogInput,
  type RecordTriageToPostHogResult,
} from "./record-triage-to-posthog";
import {
  shipErrorsToPostHogBestEffort,
  type CIErrorEvent,
  type CIErrorContext,
} from "../../../../src/posthog/errors";
import { createErrorSignature } from "../../../../src/utils/error-signature";

type PrimaryErrorCandidate = {
  message: string;
  category?: string;
  filepath?: string;
  reason?: string;
};

export interface FinalizeTriageResult {
  markdown: string;
  posthog: RecordTriageToPostHogResult;
}

if (import.meta.main) {
  try {
    const input = JSON.parse(await Bun.stdin.text()) as RecordTriageToPostHogInput;
    const result = await finalizeTriage(input);
    console.log(result.markdown);

    if (result.posthog.recorded) {
      console.error("[posthog] recorded agent-v1 ci-failure-analysis event");
    } else if (result.posthog.skipped && result.posthog.reason) {
      console.error(`[posthog] skipped: ${result.posthog.reason}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ error: message }));
    process.exit(1);
  }
}

export async function finalizeTriage(
  input: RecordTriageToPostHogInput,
  deps: RecordTriageDeps = {}
): Promise<FinalizeTriageResult> {
  const markdown = formatReport(input);
  const posthog = await recordTriageToPostHog(input, deps);

  // Ship the agent's primary error to PostHog Error Tracking.
  // The agent has already reasoned about which error is the real root cause —
  // this curated pick is higher quality than the raw regex-extracted errors
  // that deep-logs.ts ships during extraction (source: "extraction").
  shipAgentPrimaryError(input);

  return {
    markdown,
    posthog,
  };
}

/**
 * Ship the agent's identified primary error to PostHog Error Tracking
 * as a curated $exception with source: "agent". This is the LLM-picked
 * error — higher quality than the regex-extracted candidates.
 *
 * If the agent identified a primary error in its summary, we ship that.
 * Otherwise we take the first error from the errors array.
 */
function shipAgentPrimaryError(input: RecordTriageToPostHogInput): void {
  const token = process.env.POSTHOG_PROJECT_TOKEN;
  if (!token) return;
  if (!input.errors || input.errors.length === 0) return;

  const primaryError = selectPrimaryError(input);
  if (!primaryError) return;

  const ciContext: CIErrorContext = {
    repo: input.repo,
    runId: input.runId,
    jobName: input.jobName ?? input.failedJobs[0]?.name ?? "unknown",
    branch: input.branch,
    headSha: input.headSha,
    workflowName: input.workflowName,
  };

  const agentError: CIErrorEvent = {
    message: primaryError.message,
    signature: createErrorSignature(primaryError.message),
    filePaths: primaryError.filepath ? [primaryError.filepath] : [],
    // Use the agent's summary as context — this is the LLM's reasoning.
    context: [
      `[Agent verdict: ${input.classification} (${input.confidence})]`,
      "",
      input.summary,
      primaryError.reason ? `[Why the agent picked this error]\n${primaryError.reason}` : "",
      "",
      "[Raw error context]",
      primaryError.message,
    ].filter(Boolean).join("\n"),
    selectionSource: "agent",
    selectionReason: primaryError.reason,
  };

  // Ship with source override to distinguish from extraction-phase errors
  shipErrorsToPostHogBestEffort([agentError], ciContext, token);
}

function selectPrimaryError(
  input: RecordTriageToPostHogInput
): PrimaryErrorCandidate | undefined {
  if (input.primaryError?.message?.trim()) {
    return input.primaryError;
  }

  const fallback = input.errors[0];
  if (!fallback) return undefined;

  return {
    message: fallback.message,
    category: fallback.category,
    filepath: fallback.filepath,
  };
}
