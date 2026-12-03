export interface CIJobLogEvent {
  repo: string;
  runId: string;
  runAttempt?: string | number;
  jobId: string | number;
  jobName: string;
  log: string;
  headSha?: string;
  branch?: string;
  workflowName?: string;
  actor?: string;
  eventName?: string;
  provider?: string;
  startedAt?: string;
  completedAt?: string;
  capturedAt?: string;
  deploymentEnvironment?: string;
  severityText?: "TRACE" | "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";
}

export interface PostHogLogsOptions {
  logsUrl?: string;
  tokenEnvVar?: string;
  instrumentationScope?: string;
}

const POSTHOG_EU_LOGS_URL = "https://eu.i.posthog.com/i/v1/logs";
const DEFAULT_SCOPE = "ci-culprit-scout";
const MAX_LOG_BODY_BYTES = 512_000;

const SEVERITY_NUMBER_BY_TEXT = {
  TRACE: 1,
  DEBUG: 5,
  INFO: 9,
  WARN: 13,
  ERROR: 17,
  FATAL: 21,
} as const;

export function buildLogsPayload(
  event: CIJobLogEvent,
  options: PostHogLogsOptions = {}
): { url: string; body: string } {
  const severityText = event.severityText ?? "ERROR";
  const timestamp = toUnixNanos(event.capturedAt ?? event.completedAt ?? event.startedAt);
  const logBody = truncateLogBody(event.log);
  const payload = {
    resourceLogs: [{
      resource: {
        attributes: compactAttributes([
          stringAttribute("service.name", event.repo),
          stringAttribute("deployment.environment", event.deploymentEnvironment ?? "ci"),
          stringAttribute("ci.provider", event.provider ?? "github-actions"),
        ]),
      },
      scopeLogs: [{
        scope: {
          name: options.instrumentationScope ?? DEFAULT_SCOPE,
          version: "1.0.0",
        },
        logRecords: [{
          timeUnixNano: timestamp,
          observedTimeUnixNano: timestamp,
          severityNumber: SEVERITY_NUMBER_BY_TEXT[severityText],
          severityText,
          body: { stringValue: logBody },
          attributes: compactAttributes([
            stringAttribute("ci.run_id", String(event.runId)),
            stringAttribute("ci.run_attempt", event.runAttempt != null ? String(event.runAttempt) : undefined),
            stringAttribute("ci.job_id", String(event.jobId)),
            stringAttribute("ci.job_name", event.jobName),
            stringAttribute("ci.head_sha", event.headSha),
            stringAttribute("ci.branch", event.branch),
            stringAttribute("ci.workflow", event.workflowName),
            stringAttribute("ci.actor", event.actor),
            stringAttribute("ci.event", event.eventName),
            stringAttribute("ci.started_at", event.startedAt),
            stringAttribute("ci.completed_at", event.completedAt),
            stringAttribute("ci.log_type", "job_output"),
          ]),
        }],
      }],
    }],
  };

  return {
    url: options.logsUrl ?? POSTHOG_EU_LOGS_URL,
    body: JSON.stringify(payload),
  };
}

export function buildLogsCurlCommand(
  event: CIJobLogEvent,
  options: PostHogLogsOptions = {}
): string {
  const tokenEnvVar = options.tokenEnvVar ?? "POSTHOG_PROJECT_TOKEN";
  const { url, body } = buildLogsPayload(event, options);
  const escapedBody = body.replace(/'/g, "'\\''");

  return [
    `${tokenEnvVar}="\${${tokenEnvVar}:?${tokenEnvVar} is required}"`,
    "curl -sS --fail-with-body -X POST",
    `'${url.replace(/'/g, "'\\''")}'`,
    `-H "Authorization: Bearer \$${tokenEnvVar}"`,
    "-H 'Content-Type: application/json'",
    `--data-binary '${escapedBody}'`,
  ].join(" ");
}

export async function sendLogsPayload(
  event: CIJobLogEvent,
  token: string,
  options: PostHogLogsOptions = {}
): Promise<{ status: number; url: string }> {
  const { url, body } = buildLogsPayload(event, options);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`PostHog logs ingest failed: HTTP ${response.status}: ${errorBody}`);
  }

  return { status: response.status, url };
}

function compactAttributes(
  values: Array<{ key: string; value: { stringValue: string } } | undefined>
): Array<{ key: string; value: { stringValue: string } }> {
  return values.filter((value): value is { key: string; value: { stringValue: string } } => Boolean(value));
}

function stringAttribute(key: string, value: string | undefined) {
  if (value == null || value === "") return undefined;
  return {
    key,
    value: { stringValue: value },
  };
}

function toUnixNanos(value?: string): string {
  const timestampMs = value ? Date.parse(value) : Date.now();
  const safeMs = Number.isNaN(timestampMs) ? Date.now() : timestampMs;
  return `${safeMs}000000`;
}

function truncateLogBody(log: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(log).length <= MAX_LOG_BODY_BYTES) {
    return log;
  }

  const originalBytes = encoder.encode(log).length;
  const suffix = `\n... [truncated ${originalBytes - MAX_LOG_BODY_BYTES} bytes to fit PostHog limits]`;
  const suffixBytes = encoder.encode(suffix).length;
  const targetBytes = Math.max(0, MAX_LOG_BODY_BYTES - suffixBytes);

  let truncated = log.slice(0, targetBytes);
  while (truncated.length > 0 && encoder.encode(truncated).length > targetBytes) {
    truncated = truncated.slice(0, -1);
  }

  return truncated + suffix;
}
