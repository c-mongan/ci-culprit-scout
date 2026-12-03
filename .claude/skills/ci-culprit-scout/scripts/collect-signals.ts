#!/usr/bin/env bun
/**
 * Signal collector — runs all pattern checks on errors and returns raw signals.
 * Does NOT classify or make decisions — that's the LLM's job.
 * Reads JSON array of error strings from stdin.
 */

import { extractInfraSignals } from "../../../../src/extractors/infra-signals";

const errors: string[] = JSON.parse(await Bun.stdin.text());
const signals = extractInfraSignals(errors);

console.log(JSON.stringify({
  totalErrors: errors.length,
  patternsChecked: signals.patternsChecked,
  categoriesChecked: signals.categoriesChecked,
  infraMatches: signals.matches,
  unmatchedErrors: signals.unmatched,
  // Guidance for LLM (not a verdict)
  note: signals.unmatched.length > 0
    ? `${signals.unmatched.length} error(s) did not match any known infra pattern. Use your reasoning to classify them.`
    : "All errors matched known infra patterns.",
}));
