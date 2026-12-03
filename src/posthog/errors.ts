/**
 * PostHog Error Tracking integration — ships extracted CI errors as $exception
 * events so they get automatic error grouping, stack traces, and alerting in
 * PostHog's Error Tracking product.
 *
 * Same best-effort, fire-and-forget pattern as logs.ts and recorder.ts.
 */

export interface CIErrorEvent {
  /** Error message extracted from CI logs */
  message: string;
  /** Deterministic signature used as the grouping key */
  signature: string;
  /** File paths referenced in the error */
  filePaths: string[];
  /** Surrounding log context for the error */
  context: string;
  /** Whether this came from extraction heuristics or the agent's final pick */
  selectionSource?: "extraction" | "agent";
  /** Optional explanation for why the agent selected this error */
  selectionReason?: string;
}

export interface CIErrorContext {
  repo: string;
  runId: string;
  jobName: string;
  jobId?: number;
  branch?: string;
  headSha?: string;
  workflowName?: string;
}

export interface PostHogErrorsOptions {
  captureUrl?: string;
}

const POSTHOG_EU_CAPTURE_URL = "https://eu.i.posthog.com/capture/";
const EXCEPTION_EVENT_NAME = "$exception";

/**
 * Classify the error into a broad type based on the message content.
 * Used as `$exception_type` for PostHog grouping.
 */
export function classifyExceptionType(message: string): string {
  const lower = message.toLowerCase();

  if (/timeout|timed out/i.test(lower)) return "TimeoutError";
  if (/permission denied|forbidden|unauthorized/i.test(lower)) return "PermissionError";
  if (/not found|no such file|enoent/i.test(lower)) return "NotFoundError";
  if (/oom|out of memory|killed/i.test(lower)) return "OutOfMemoryError";
  if (/syntax error|parse error|unexpected token/i.test(lower)) return "SyntaxError";
  if (/type error|typeerror/i.test(lower)) return "TypeError";
  if (/connection refused|connection reset|network/i.test(lower)) return "NetworkError";
  if (/rate limit|too many requests|429/i.test(lower)) return "RateLimitError";
  if (/segmentation fault|segfault|sigsegv/i.test(lower)) return "SegmentationFault";
  if (/assertion|assert/i.test(lower)) return "AssertionError";

  return "CIError";
}

/**
 * Build a single PostHog $exception capture payload for one CI error.
 */
export function buildExceptionPayload(
  error: CIErrorEvent,
  ciContext: CIErrorContext,
  projectToken: string,
  options: PostHogErrorsOptions = {}
): { url: string; body: string } {
  const exceptionType = classifyExceptionType(error.message);

  const payload = {
    api_key: projectToken,
    event: EXCEPTION_EVENT_NAME,
    distinct_id: `ci-scout-${ciContext.repo}`,
    properties: {
      $process_person_profile: false,
      $exception_message: error.message,
      $exception_type: exceptionType,
      $exception_stack_trace_raw: error.context || error.message,
      $exception_fingerprint: [error.signature],
      $groups: {
        repo: ciContext.repo,
        ci_job: ciContext.jobName,
      },
      // CI metadata
      ci_repo: ciContext.repo,
      ci_run_id: ciContext.runId,
      ci_job_name: ciContext.jobName,
      ci_job_id: ciContext.jobId != null ? String(ciContext.jobId) : null,
      ci_branch: ciContext.branch ?? null,
      ci_head_sha: ciContext.headSha ?? null,
      ci_workflow: ciContext.workflowName ?? null,
      // Error details
      error_signature: error.signature,
      error_file_paths: error.filePaths,
      source: "ci-culprit-scout",
      error_selection_source: error.selectionSource ?? "extraction",
      error_selection_reason: error.selectionReason ?? null,
    },
  };

  return {
    url: options.captureUrl ?? POSTHOG_EU_CAPTURE_URL,
    body: JSON.stringify(payload),
  };
}

/**
 * Build payloads for a batch of CI errors from a single job.
 * Returns one payload per error — PostHog capture API takes one event at a time.
 */
export function buildExceptionPayloads(
  errors: CIErrorEvent[],
  ciContext: CIErrorContext,
  projectToken: string,
  options: PostHogErrorsOptions = {}
): Array<{ url: string; body: string }> {
  return errors.map((error) =>
    buildExceptionPayload(error, ciContext, projectToken, options)
  );
}

/**
 * Send a single $exception event to PostHog Error Tracking.
 */
export async function sendExceptionPayload(
  error: CIErrorEvent,
  ciContext: CIErrorContext,
  projectToken: string,
  options: PostHogErrorsOptions = {}
): Promise<{ status: number; url: string }> {
  const { url, body } = buildExceptionPayload(error, ciContext, projectToken, options);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`PostHog exception capture failed: HTTP ${response.status}: ${errorBody}`);
  }

  return { status: response.status, url };
}

/**
 * Ship all extracted errors for a job to PostHog Error Tracking.
 * Best-effort, fire-and-forget: never throws, never blocks.
 */
export function shipErrorsToPostHogBestEffort(
  errors: CIErrorEvent[],
  ciContext: CIErrorContext,
  projectToken: string,
  options: PostHogErrorsOptions = {}
): void {
  if (errors.length === 0) return;

  for (const error of errors) {
    sendExceptionPayload(error, ciContext, projectToken, options).catch(() => {});
  }
}
