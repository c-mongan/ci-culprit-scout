import { parseErrors, type ParsedError } from "../utils/log-parser";
import { createErrorSignature } from "../utils/error-signature";

export interface CIStep {
  name: string;
  exitCode: number | null;
  output: string;
  failed: boolean;
}

/** Context window around an error — like Azure DevOps timeline issues */
export interface ErrorContext {
  /** The error message */
  message: string;
  /** Line number in the raw log (1-based) */
  lineNumber: number;
  /** ~100 lines above and below the error */
  surrounding: string;
  /** How this error was found */
  source: "marker" | "regex";
}

export interface LogStructure {
  steps: CIStep[];
  failedSteps: CIStep[];
  /** Legacy regex-extracted errors — kept for backward compatibility */
  errors: ParsedError[];
  /** NEW: Context windows around ##[error] markers (like Azure DevOps timeline) */
  errorContexts: ErrorContext[];
  /** NEW: Raw output from failed steps (truncated to ~500 lines per step) */
  failedStepOutputs: string[];
  rawLineCount: number;
  summary: string;
}

const TIMESTAMP_PREFIX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})\s*/;
const GROUP_START = /##\[group\](.+)/;
const GROUP_END = /##\[endgroup\]/;
const ERROR_EXIT = /##\[error\]Process completed with exit code (\d+)/;
const PRE_STEP_ERROR = /##\[error\](.+)/;
const ANSI_ESCAPE = /\x1B(?:\[[0-9;]*[A-Za-z]|\([B0-9])/g;

function stripTimestamp(line: string): string {
  return line.replace(TIMESTAMP_PREFIX, "");
}

function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE, "");
}

export function extractLogStructure(log: string): LogStructure {
  const rawLines = log.split("\n");
  const steps: CIStep[] = [];
  const preStepErrors: string[] = [];
  let currentStep: { name: string; lines: string[] } | null = null;

  for (const rawLine of rawLines) {
    const line = stripTimestamp(rawLine);

    const groupMatch = line.match(GROUP_START);
    if (groupMatch) {
      // Save previous step if any
      if (currentStep) {
        steps.push(finalizeStep(currentStep));
      }
      currentStep = { name: stripAnsi((groupMatch[1] ?? "").trim()), lines: [] };
      continue;
    }

    if (GROUP_END.test(line)) {
      if (currentStep) {
        steps.push(finalizeStep(currentStep));
        currentStep = null;
      }
      continue;
    }

    // Check for error exit code (can appear inside or outside a group)
    const exitMatch = line.match(ERROR_EXIT);
    if (exitMatch) {
      if (currentStep) {
        // Finalize current step and mark as failed
        const finalized = finalizeStep(currentStep);
        finalized.exitCode = parseInt(exitMatch[1] ?? "1", 10);
        finalized.failed = true;
        steps.push(finalized);
        currentStep = null;
      } else {
        // Attach exit code to the most recent step
        const lastStep = steps[steps.length - 1];
        if (lastStep && lastStep.exitCode === null) {
          lastStep.exitCode = parseInt(exitMatch[1] ?? "1", 10);
          lastStep.failed = true;
        }
      }
      continue;
    }

    // Capture ##[error] lines that appear outside of steps (pre-step errors)
    // These are GitHub Actions runner-level errors (action resolution, secrets, etc.)
    if (!currentStep && !exitMatch) {
      const preStepMatch = line.match(PRE_STEP_ERROR);
      if (preStepMatch) {
        preStepErrors.push(stripAnsi(preStepMatch[1] ?? "").trim());
      }
    }

    // Capture output lines (in or out of a group)
    if (currentStep) {
      currentStep.lines.push(stripAnsi(line));
    } else if (line.trim()) {
      // Append to last step's output if it exists
      const lastStep = steps[steps.length - 1];
      if (lastStep) {
        lastStep.output += (lastStep.output ? "\n" : "") + stripAnsi(line);
      }
    }
  }

  // Finalize any remaining open step
  if (currentStep) {
    steps.push(finalizeStep(currentStep));
  }

  // === Unified error extraction ===
  //
  // Two sources, merged into one errorContexts array:
  //   1. ##[error] markers  — high-precision, but only some tools emit them (tsc, GitHub runner)
  //   2. parseErrors regex  — broad coverage (SyntaxError, panic, FAILED, etc.)
  //
  // Both get ±100 line context windows. Errors from source 2 that overlap with
  // source 1 (within 5 lines) are deduplicated.

  const CONTEXT_RADIUS = 100;
  const DEDUP_PROXIMITY = 5;
  const errorContexts: ErrorContext[] = [];
  const errorMarker = /##\[error\](.+)/;

  // Cleaned lines for searching (strip timestamps + ANSI once)
  const cleanedLines = rawLines.map(l => stripAnsi(stripTimestamp(l)));

  // Source 1: ##[error] markers
  for (let i = 0; i < rawLines.length; i++) {
    const line = cleanedLines[i] ?? "";
    const match = line.match(errorMarker);
    if (match && !ERROR_EXIT.test(line)) {
      const message = stripAnsi(match[1] ?? "").trim();
      const start = Math.max(0, i - CONTEXT_RADIUS);
      const end = Math.min(rawLines.length, i + CONTEXT_RADIUS + 1);
      const surrounding = cleanedLines.slice(start, end).join("\n");

      errorContexts.push({ message, lineNumber: i + 1, surrounding, source: "marker" });
    }
  }

  // Source 2: regex-based errors (broader coverage)
  const errors = parseErrors(log);

  // For each parseErrors result not already covered by a marker-based context,
  // find it in the raw log and generate a context window.
  const markerLines = new Set(errorContexts.map(c => c.lineNumber));

  for (const err of errors) {
    if (err.message.includes("Process completed with exit code")) continue;

    // Find the line in the raw log by searching for the error text
    const normalizedMsg = err.message.toLowerCase();
    let bestLine = -1;

    // Prefer the LAST occurrence (detailed tracebacks appear later)
    for (let i = cleanedLines.length - 1; i >= 0; i--) {
      if (cleanedLines[i]!.toLowerCase().includes(normalizedMsg)) {
        bestLine = i;
        break;
      }
    }

    if (bestLine === -1) continue;

    // Skip if a marker-based context already covers this line (within proximity)
    const tooClose = [...markerLines].some(
      ml => Math.abs(ml - (bestLine + 1)) <= DEDUP_PROXIMITY
    );
    if (tooClose) continue;

    // Generate context window
    const start = Math.max(0, bestLine - CONTEXT_RADIUS);
    const end = Math.min(rawLines.length, bestLine + CONTEXT_RADIUS + 1);
    const surrounding = cleanedLines.slice(start, end).join("\n");

    errorContexts.push({
      message: err.message,
      lineNumber: bestLine + 1,
      surrounding,
      source: "regex",
    });
  }
  const failedSteps = steps.filter((s) => s.failed);

  // Add pre-step errors (action resolution failures, secrets errors, etc.)
  for (const preErr of preStepErrors) {
    if (preErr && !errors.some(e => e.message.includes(preErr))) {
      errors.unshift({ message: preErr, filePaths: [], context: "[pre-step runner error]" });
    }
  }

  // If we have pre-step errors but no failed steps, create a synthetic failed step
  if (preStepErrors.length > 0 && failedSteps.length === 0) {
    const syntheticStep: CIStep = {
      name: "GitHub Actions Runner",
      exitCode: 1,
      output: preStepErrors.join("\n"),
      failed: true,
    };
    steps.unshift(syntheticStep);
    failedSteps.push(syntheticStep);
  }

  // NEW: Raw failed step outputs (truncated to ~500 lines each)
  // This gives the LLM the FULL context of what happened, not just extracted errors.
  const MAX_STEP_OUTPUT_LINES = 500;
  const failedStepOutputs = failedSteps.map(step => {
    const lines = step.output.split("\n");
    if (lines.length <= MAX_STEP_OUTPUT_LINES) return step.output;
    // Keep first 200 + last 300 (details usually at the end)
    const head = lines.slice(0, 200);
    const tail = lines.slice(-300);
    return [...head, `\n... (${lines.length - 500} lines truncated) ...\n`, ...tail].join("\n");
  });

  const summary = `${steps.length} steps, ${failedSteps.length} failed` +
    (failedSteps.length > 0
      ? ` (${failedSteps.map((s) => `'${s.name}'`).join(", ")})`
      : "");

  return {
    steps, failedSteps, errors, errorContexts, failedStepOutputs,
    rawLineCount: rawLines.length, summary
  };
}

function finalizeStep(step: { name: string; lines: string[] }): CIStep {
  return {
    name: step.name,
    exitCode: null,
    output: step.lines.filter((l) => l.trim()).join("\n"),
    failed: false,
  };
}

// --- Multi-job triage types and analysis ---

export interface MultiJobTriageInput {
  runId: number;
  jobs: {
    jobId: number;
    jobName: string;
    conclusion: "failure" | "success" | "cancelled";
    log?: string; // raw log text for failed jobs
  }[];
}

export interface MultiJobTriageResult {
  runId: number;
  totalJobs: number;
  failedJobs: number;
  passedJobs: number;
  perJobResults: {
    jobId: number;
    jobName: string;
    conclusion: string;
    errors: string[]; // extracted error messages
    errorSignatures: string[]; // hashed signatures for dedup
    classification?: string; // LLM fills this in — we just provide data
  }[];
  crossJobSignal: {
    allJobsSameError: boolean; // all failed jobs have the same error -> likely CODE_BREAK
    mixedErrors: boolean; // different errors per job -> independent failures
    singleJobFailure: boolean; // only 1 job failed -> focused investigation
    sharedErrorSignatures: string[]; // errors appearing in 2+ jobs
  };
}

/**
 * Analyze a multi-job CI run to extract per-job errors and cross-job correlation signals.
 *
 * Uses parseErrors (from log-parser) for error extraction and createErrorSignature
 * (from error-signature) for cross-job deduplication. The LLM uses the cross-job
 * signals to decide whether failures share a root cause or are independent.
 */
export function analyzeMultiJobRun(input: MultiJobTriageInput): MultiJobTriageResult {
  const failedJobs = input.jobs.filter((j) => j.conclusion === "failure");
  const passedJobs = input.jobs.filter((j) => j.conclusion === "success");

  // Extract errors + signatures per job
  const perJobResults = input.jobs.map((job) => {
    let errors: string[] = [];
    let errorSignatures: string[] = [];

    if (job.conclusion === "failure" && job.log) {
      const parsed = parseErrors(job.log);
      errors = parsed.map((e) => e.message);
      // Deduplicate signatures within a single job
      const sigSet = new Set<string>();
      for (const msg of errors) {
        sigSet.add(createErrorSignature(msg));
      }
      errorSignatures = [...sigSet];
    }

    return {
      jobId: job.jobId,
      jobName: job.jobName,
      conclusion: job.conclusion,
      errors,
      errorSignatures,
    };
  });

  // Compute cross-job signals
  const failedResults = perJobResults.filter((j) => j.conclusion === "failure");
  const failedWithErrors = failedResults.filter((j) => j.errorSignatures.length > 0);

  // Collect signature -> job count mapping
  const signatureCounts = new Map<string, number>();
  for (const job of failedWithErrors) {
    for (const sig of job.errorSignatures) {
      signatureCounts.set(sig, (signatureCounts.get(sig) ?? 0) + 1);
    }
  }

  // Signatures appearing in 2+ jobs
  const sharedErrorSignatures = [...signatureCounts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([sig]) => sig);

  // allJobsSameError: every failing job (with errors) has the exact same set of signatures
  let allJobsSameError = false;
  if (failedWithErrors.length >= 2) {
    const firstSigs = new Set(failedWithErrors[0]!.errorSignatures);
    allJobsSameError = failedWithErrors.every((job) => {
      const jobSigs = new Set(job.errorSignatures);
      return (
        jobSigs.size === firstSigs.size &&
        [...jobSigs].every((s) => firstSigs.has(s))
      );
    });
  }

  // mixedErrors: 2+ failing jobs with errors, and they're NOT all the same
  const mixedErrors = failedWithErrors.length >= 2 && !allJobsSameError;

  // singleJobFailure: exactly 1 job failed
  const singleJobFailure = failedJobs.length === 1;

  return {
    runId: input.runId,
    totalJobs: input.jobs.length,
    failedJobs: failedJobs.length,
    passedJobs: passedJobs.length,
    perJobResults,
    crossJobSignal: {
      allJobsSameError,
      mixedErrors,
      singleJobFailure,
      sharedErrorSignatures,
    },
  };
}
