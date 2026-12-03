#!/usr/bin/env bun
/**
 * Ship a failed CI job log to PostHog Logs via OTLP HTTP.
 *
 * This script is called by the GitHub Action (.github/examples/posthog-ci-memory.yml)
 * to ship raw CI logs to PostHog before auto-triage runs. No LLM is involved.
 *
 * Reads JSON from stdin:
 * {
 *   "repo": "owner/repo",
 *   "runId": "123",
 *   "jobId": "456",
 *   "jobName": "test",
 *   "log": "raw log text",
 *   "runAttempt": 1,
 *   "headSha": "abc123",
 *   "branch": "main",
 *   "workflowName": "CI",
 *   "actor": "alice",
 *   "eventName": "push",
 *   "startedAt": "2026-03-22T10:00:00Z",
 *   "completedAt": "2026-03-22T10:01:00Z"
 * }
 *
 * Environment:
 *   POSTHOG_PROJECT_TOKEN — PostHog project token (phc_...)
 *   POSTHOG_LOGS_URL      — Optional override for OTLP logs endpoint
 */

import { sendLogsPayload, type CIJobLogEvent } from "../../src/posthog/logs";

interface ShipJobLogInput extends CIJobLogEvent {
  dryRun?: boolean;
}

if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    const input = JSON.parse(raw) as ShipJobLogInput;

    if (!input.repo || !input.runId || !input.jobId || !input.jobName || !input.log) {
      throw new Error("Missing required fields: repo, runId, jobId, jobName, log");
    }

    const logsUrl = process.env.POSTHOG_LOGS_URL;
    if (input.dryRun) {
      console.log(JSON.stringify({
        repo: input.repo,
        jobName: input.jobName,
        shipped: false,
        dryRun: true,
        logsUrl: logsUrl ?? "https://eu.i.posthog.com/i/v1/logs",
        bytes: input.log.length,
        lines: input.log.split("\n").length,
      }));
      process.exit(0);
    }

    const token = process.env.POSTHOG_PROJECT_TOKEN;
    if (!token) {
      throw new Error("POSTHOG_PROJECT_TOKEN is required.");
    }

    const response = await sendLogsPayload(input, token, { logsUrl });
    console.log(JSON.stringify({
      repo: input.repo,
      jobName: input.jobName,
      shipped: true,
      status: response.status,
      logsUrl: response.url,
      bytes: input.log.length,
      lines: input.log.split("\n").length,
    }));
  } catch (error) {
    console.error(JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
    }));
    process.exit(1);
  }
}
