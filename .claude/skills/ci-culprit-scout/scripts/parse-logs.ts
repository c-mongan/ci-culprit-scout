#!/usr/bin/env bun
/**
 * Log data collector.
 * Reads raw CI log from stdin, extracts CI step structure + error data.
 * Fast — no LLM calls. Collects data for LLM to reason about.
 */

import { extractLogStructure } from "../../../../src/extractors/log-structure";
import { createErrorSignature } from "../../../../src/utils/error-signature";

const input = await Bun.stdin.text();
const structure = extractLogStructure(input);

const enrichedErrors = structure.errors.map((e) => ({
  ...e,
  signature: createErrorSignature(e.message),
}));

console.log(JSON.stringify({
  summary: structure.summary,
  rawLineCount: structure.rawLineCount,
  steps: structure.steps.map((s) => ({
    name: s.name,
    exitCode: s.exitCode,
    failed: s.failed,
    outputPreview: s.output.slice(0, 500),
  })),
  failedSteps: structure.failedSteps.map((s) => ({
    name: s.name,
    exitCode: s.exitCode,
    output: s.output,
  })),
  // NEW: ##[error] markers with ~100 lines of context (Azure DevOps-style)
  // USE THESE FIRST — they're the CI system's own error markers with raw context
  errorContexts: structure.errorContexts.map((ec) => ({
    message: ec.message,
    lineNumber: ec.lineNumber,
    surrounding: ec.surrounding.slice(0, 5000), // Cap at 5K chars per context window
  })),
  // NEW: Raw output from failed steps (the LLM sees everything, decides what matters)
  failedStepOutputs: structure.failedStepOutputs,
  // Legacy regex-extracted errors (fallback if no ##[error] markers)
  errorCount: enrichedErrors.length,
  errors: enrichedErrors,
}));
