export interface TriageEvent {
  repo: string;
  runId: string;
  jobName: string;
  classification: "infra" | "intermittent" | "code-break" | "environment" | "unknown";
  confidence: "high" | "medium" | "low";
  headSha?: string;
  branch?: string;
  workflowName?: string;
  provider?: string;
  infraCategory?: string;
  culpritSha?: string;
  culpritAuthor?: string;
  errorSignatures: string[];
  durationMs: number;
  failedStepCount?: number;
  suspectCount?: number;
  matchedCategories?: string[];
  suggestedAction?: string;
  triageVersion?: string;
  signalCount?: number;
  unmatchedCount?: number;
  fixSuggestion?: string;
  htmlUrl?: string;
  totalJobCount?: number;
  failedJobCount?: number;
  errorCount?: number;
  investigationDurationMs?: number;
  logSource?: "posthog" | "github";
  primaryErrorMessage?: string;
  primaryErrorSignature?: string;
  primaryErrorCategory?: string;
  primaryErrorReason?: string;
}

const POSTHOG_EU_CAPTURE_URL = "https://eu.i.posthog.com/capture/";
const EVENT_NAME = "ci-failure-analysis";

export interface PostHogCaptureOptions {
  captureUrl?: string;
}

/**
 * Build the PostHog capture payload for a triage event.
 * Returns the URL and JSON body string ready for an HTTP POST.
 */
export function buildCapturePayload(
  event: TriageEvent,
  projectToken: string,
  options: PostHogCaptureOptions = {}
): { url: string; body: string } {
  const payload = {
    api_key: projectToken,
    event: EVENT_NAME,
    distinct_id: `ci-scout-${event.repo}`,
    properties: {
      $process_person_profile: false,
      $groups: {
        repo: event.repo,
        ci_job: event.jobName,
      },
      repo: event.repo,
      run_id: event.runId,
      job_name: event.jobName,
      classification: event.classification,
      confidence: event.confidence,
      head_sha: event.headSha ?? null,
      branch: event.branch ?? null,
      workflow_name: event.workflowName ?? null,
      provider: event.provider ?? null,
      infra_category: event.infraCategory ?? null,
      culprit_sha: event.culpritSha ?? null,
      culprit_author: event.culpritAuthor ?? null,
      error_signatures: event.errorSignatures,
      duration_ms: event.durationMs,
      failed_step_count: event.failedStepCount ?? null,
      suspect_count: event.suspectCount ?? null,
      matched_categories: event.matchedCategories ?? [],
      suggested_action: event.suggestedAction ?? null,
      triage_version: event.triageVersion ?? "v1",
      signal_count: event.signalCount ?? null,
      unmatched_count: event.unmatchedCount ?? null,
      fix_suggestion: event.fixSuggestion ?? null,
      html_url: event.htmlUrl ?? null,
      total_job_count: event.totalJobCount ?? null,
      failed_job_count: event.failedJobCount ?? null,
      error_count: event.errorCount ?? null,
      investigation_duration_ms: event.investigationDurationMs ?? null,
      log_source: event.logSource ?? null,
      primary_error_message: event.primaryErrorMessage ?? null,
      primary_error_signature: event.primaryErrorSignature ?? null,
      primary_error_category: event.primaryErrorCategory ?? null,
      primary_error_reason: event.primaryErrorReason ?? null,
    },
  };

  return {
    url: options.captureUrl ?? POSTHOG_EU_CAPTURE_URL,
    body: JSON.stringify(payload),
  };
}

/**
 * Build a curl command string the agent can execute via Bash
 * to record the triage event to PostHog.
 */
export function buildCurlCommand(
  event: TriageEvent,
  options: PostHogCaptureOptions & { projectTokenEnvVar?: string } = {}
): string {
  const url = options.captureUrl ?? POSTHOG_EU_CAPTURE_URL;
  const projectTokenEnvVar = options.projectTokenEnvVar ?? "POSTHOG_PROJECT_TOKEN";
  const serializedEvent = JSON.stringify(event).replace(/'/g, "'\\''");
  const inlineScript = [
    "const event = JSON.parse(process.argv[1]);",
    `const payload = ${JSON.stringify(buildPayloadTemplate()).replace(/"/g, '\\"')};`,
    "payload.api_key = process.env.POSTHOG_PROJECT_TOKEN;",
    "payload.distinct_id = `ci-scout-${event.repo}`;",
    "payload.properties.$groups.repo = event.repo;",
    "payload.properties.$groups.ci_job = event.jobName;",
    "payload.properties.repo = event.repo;",
    "payload.properties.run_id = event.runId;",
    "payload.properties.job_name = event.jobName;",
    "payload.properties.classification = event.classification;",
    "payload.properties.confidence = event.confidence;",
    "payload.properties.head_sha = event.headSha ?? null;",
    "payload.properties.branch = event.branch ?? null;",
    "payload.properties.workflow_name = event.workflowName ?? null;",
    "payload.properties.provider = event.provider ?? null;",
    "payload.properties.infra_category = event.infraCategory ?? null;",
    "payload.properties.culprit_sha = event.culpritSha ?? null;",
    "payload.properties.culprit_author = event.culpritAuthor ?? null;",
    "payload.properties.error_signatures = event.errorSignatures;",
    "payload.properties.duration_ms = event.durationMs;",
    "payload.properties.failed_step_count = event.failedStepCount ?? null;",
    "payload.properties.suspect_count = event.suspectCount ?? null;",
    "payload.properties.matched_categories = event.matchedCategories ?? [];",
    "payload.properties.suggested_action = event.suggestedAction ?? null;",
    "payload.properties.triage_version = event.triageVersion ?? 'v1';",
    "payload.properties.signal_count = event.signalCount ?? null;",
    "payload.properties.unmatched_count = event.unmatchedCount ?? null;",
    "payload.properties.fix_suggestion = event.fixSuggestion ?? null;",
    "payload.properties.html_url = event.htmlUrl ?? null;",
    "payload.properties.total_job_count = event.totalJobCount ?? null;",
    "payload.properties.failed_job_count = event.failedJobCount ?? null;",
    "payload.properties.error_count = event.errorCount ?? null;",
    "payload.properties.investigation_duration_ms = event.investigationDurationMs ?? null;",
    "payload.properties.log_source = event.logSource ?? null;",
    "payload.properties.primary_error_message = event.primaryErrorMessage ?? null;",
    "payload.properties.primary_error_signature = event.primaryErrorSignature ?? null;",
    "payload.properties.primary_error_category = event.primaryErrorCategory ?? null;",
    "payload.properties.primary_error_reason = event.primaryErrorReason ?? null;",
    "process.stdout.write(JSON.stringify(payload));",
  ].join(" ");
  const escapedScript = inlineScript.replace(/'/g, "'\\''");

  return [
    `${projectTokenEnvVar}="\${${projectTokenEnvVar}:?${projectTokenEnvVar} is required}"`,
    `POSTHOG_PROJECT_TOKEN="\${${projectTokenEnvVar}}"`,
    "bun -e",
    `'${escapedScript}'`,
    `'${serializedEvent}'`,
    "|",
    "curl -sS --fail-with-body -X POST",
    `'${url.replace(/'/g, "'\\''")}'`,
    "-H 'Content-Type: application/json'",
    "--data-binary @-",
  ].join(" ");
}

export async function sendCapturePayload(
  event: TriageEvent,
  projectToken: string,
  options: PostHogCaptureOptions = {}
): Promise<{ status: number; url: string }> {
  const { url, body } = buildCapturePayload(event, projectToken, options);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`PostHog capture failed: HTTP ${response.status}: ${errorBody}`);
  }

  return { status: response.status, url };
}

function buildPayloadTemplate() {
  return {
    api_key: "",
    event: EVENT_NAME,
    distinct_id: "",
    properties: {
      $process_person_profile: false,
      $groups: {
        repo: "",
        ci_job: "",
      },
      repo: "",
      run_id: "",
      job_name: "",
      classification: "",
      confidence: "",
      head_sha: null,
      branch: null,
      workflow_name: null,
      provider: null,
      infra_category: null,
      culprit_sha: null,
      culprit_author: null,
      error_signatures: [],
      duration_ms: 0,
      failed_step_count: null,
      suspect_count: null,
      matched_categories: [],
      suggested_action: null,
      triage_version: "v1",
      signal_count: null,
      unmatched_count: null,
      fix_suggestion: null,
      html_url: null,
      total_job_count: null,
      failed_job_count: null,
      error_count: null,
      investigation_duration_ms: null,
      log_source: null,
      primary_error_message: null,
      primary_error_signature: null,
      primary_error_category: null,
      primary_error_reason: null,
    },
  };
}
