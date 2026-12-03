export interface TriageReport {
  repo: string;
  runId: string;
  classification: "infra" | "intermittent" | "code-break" | "environment" | "unknown";
  confidence: "high" | "medium" | "low";
  summary: string;
  failedJobs: { name: string; exitCode: number | null }[];
  errors: { message: string; category?: string; filepath?: string }[];
  primaryError?: { message: string; category?: string; filepath?: string; reason?: string };
  suspects?: { sha: string; author: string; message: string; reason: string }[];
  suggestedAction: string;
}

const STATUS_EMOJI: Record<TriageReport["classification"], string> = {
  "code-break": "\u{1F534}",
  intermittent: "\u{1F7E1}",
  infra: "\u{1F527}",
  environment: "\u2699\uFE0F",
  unknown: "\u2753", // Question mark emoji
};

const CLASSIFICATION_LABEL: Record<TriageReport["classification"], string> = {
  "code-break": "Code Break",
  intermittent: "Intermittent",
  infra: "Infra",
  environment: "Environment",
  unknown: "Unknown",
};

const MAX_ERROR_LENGTH = 200;

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max) + "\u2026";
}

function escapeMarkdown(text: string): string {
  if (!text) return "";
  return text
    .replace(/\r?\n/g, " ")
    .replace(/\|/g, "\\|")
    .replace(/`/g, "\\`");
}

function formatInlineCode(text: string): string {
  if (!text) return "``";
  const normalized = text.replace(/\r?\n/g, " ");
  const maxBackticks = normalized.match(/`+/g)?.reduce((max, run) => {
    return Math.max(max, run.length);
  }, 0) ?? 0;
  const fence = "`".repeat(maxBackticks + 1);
  return `${fence}${normalized}${fence}`;
}

export function formatReport(report: TriageReport): string {
  const emoji = STATUS_EMOJI[report.classification];
  const label = CLASSIFICATION_LABEL[report.classification];
  const lines: string[] = [];

  // Header
  lines.push(`## ${emoji} CI Failure: ${label} Issue`);
  lines.push("");

  // Classification badge
  lines.push(`**Classification:** ${label} (${report.confidence} confidence)`);
  lines.push("");

  // Summary
  lines.push(`**Summary:** ${escapeMarkdown(report.summary)}`);
  lines.push("");

  // Failed jobs table
  if (report.failedJobs.length > 0) {
    lines.push("### Failed Jobs");
    lines.push("| Job | Exit Code |");
    lines.push("|-----|-----------|");
    for (const job of report.failedJobs) {
      const code = job.exitCode === null ? "N/A" : String(job.exitCode);
      lines.push(`| ${escapeMarkdown(job.name)} | ${code} |`);
    }
    lines.push("");
  }

  // Errors
  if (report.errors.length > 0) {
    lines.push("### Errors");
    for (const err of report.errors) {
      const msg = truncate(err.message.replace(/\r?\n/g, " "), MAX_ERROR_LENGTH);
      if (err.category) {
        lines.push(`- ${formatInlineCode(msg)} (${err.category})`);
      } else {
        lines.push(`- ${formatInlineCode(msg)}`);
      }
    }
    lines.push("");
  }

  if (report.primaryError) {
    lines.push("### Agent Primary Error");
    lines.push(`- ${formatInlineCode(truncate(report.primaryError.message.replace(/\r?\n/g, " "), MAX_ERROR_LENGTH))}`);
    if (report.primaryError.reason) {
      lines.push(`- Why this one: ${escapeMarkdown(report.primaryError.reason)}`);
    }
    lines.push("");
  }

  // Suspects table (only for code-break, and only if there are suspects)
  if (
    report.classification === "code-break" &&
    report.suspects &&
    report.suspects.length > 0
  ) {
    lines.push("### Suspects");
    lines.push("| # | Commit | Author | Why |");
    lines.push("|---|--------|--------|-----|");
    for (const [index, suspect] of report.suspects.entries()) {
      const s = suspect;
      const shortSha = s.sha.slice(0, 7);
      lines.push(
        `| ${index + 1} | ${formatInlineCode(shortSha)} \u2014 ${escapeMarkdown(s.message)} | ${escapeMarkdown(s.author)} | ${escapeMarkdown(s.reason)} |`
      );
    }
    lines.push("");
  }

  // Suggested action
  lines.push("### Suggested Action");
  lines.push(escapeMarkdown(report.suggestedAction));
  lines.push("");

  // Footer
  lines.push("---");
  lines.push("*\u{1F916} Triaged by CI Culprit Scout*");

  return lines.join("\n");
}
