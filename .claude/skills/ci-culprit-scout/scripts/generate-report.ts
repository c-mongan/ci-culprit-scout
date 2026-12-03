#!/usr/bin/env bun
/**
 * HTML triage report generator.
 * Reads triage data as JSON from stdin, normalizes it, and writes a report to disk.
 *
 * Usage:
 *   echo '<json>' | bun run .claude/skills/ci-culprit-scout/scripts/generate-report.ts output.html
 */

import { resolve } from "path";
import type { TriageReport } from "../../../../src/report/formatter";

export interface GenerateReportJob {
  name: string;
  status: string;
  exitCode: number | null;
  duration: string;
}

export interface GenerateReportError {
  message: string;
  filepath?: string;
  category?: string;
}

export interface GenerateReportSuspect {
  rank?: number;
  sha: string;
  message: string;
  author: string;
  date?: string;
  files?: string[];
  reason?: string;
}

export interface GenerateReportInput
  extends Omit<Partial<TriageReport>, "failedJobs" | "errors" | "suspects"> {
  title?: string;
  branch?: string;
  sha?: string;
  timestamp?: string;
  failedJobs?: TriageReport["failedJobs"];
  jobs?: GenerateReportJob[];
  errors?: GenerateReportError[];
  suspects?: GenerateReportSuspect[];
  fix?: {
    description?: string;
    command?: string;
  };
}

export interface NormalizedGenerateReport {
  title: string;
  repo: string;
  runId: string;
  branch: string;
  sha: string;
  classification: "code-break" | "infra" | "intermittent" | "environment";
  classificationLabel: string;
  confidence: string;
  confidencePercent: number;
  summary: string;
  jobs: GenerateReportJob[];
  errors: GenerateReportError[];
  suspects: NormalizedSuspect[];
  fixDescription: string;
  fixCommand?: string;
  timestamp: string;
}

type NormalizedSuspect = {
  rank: number;
  sha: string;
  message: string;
  author: string;
  date: string;
  files: string[];
  reason: string;
};

const CLASSIFICATION_LABELS: Record<
  NormalizedGenerateReport["classification"],
  string
> = {
  "code-break": "Code Break",
  intermittent: "Intermittent",
  infra: "Infra",
  environment: "Environment",
};

const CONFIDENCE_PERCENT: Record<string, number> = {
  high: 95,
  medium: 75,
  low: 45,
};

const colorMap: Record<string, { accent: string; bg: string; border: string }> = {
  "code break": { accent: "#ff4757", bg: "rgba(255,71,87,0.08)", border: "rgba(255,71,87,0.25)" },
  infra: { accent: "#3b82f6", bg: "rgba(59,130,246,0.08)", border: "rgba(59,130,246,0.25)" },
  intermittent: { accent: "#ffa502", bg: "rgba(255,165,2,0.08)", border: "rgba(255,165,2,0.25)" },
  environment: { accent: "#2ed573", bg: "rgba(46,213,115,0.08)", border: "rgba(46,213,115,0.25)" },
};

export function normalizeGenerateReportInput(input: GenerateReportInput): NormalizedGenerateReport {
  const classification = normalizeClassification(input.classification);
  const classificationLabel = CLASSIFICATION_LABELS[classification];
  const confidence = normalizeConfidenceLabel(input.confidence);
  const confidencePercent = confidenceToPercent(input.confidence);
  const jobs = normalizeJobs(input);
  const errors = normalizeErrors(input.errors ?? []);
  const suspects = normalizeSuspects(input.suspects ?? []);

  return {
    title: input.title ?? `CI Failure: ${classificationLabel} Issue`,
    repo: input.repo ?? "",
    runId: input.runId ?? "",
    branch: input.branch ?? "",
    sha: input.sha ?? "",
    classification,
    classificationLabel,
    confidence,
    confidencePercent,
    summary: input.summary ?? input.suggestedAction ?? "",
    jobs,
    errors,
    suspects,
    fixDescription: input.fix?.description ?? input.suggestedAction ?? "No fix suggested",
    fixCommand: input.fix?.command,
    timestamp: input.timestamp ?? new Date().toISOString(),
  };
}

export function renderGenerateReportHtml(report: NormalizedGenerateReport): string {
  const classKey = report.classification.replace(/-/g, " ");
  const colors = colorMap[classKey] ?? colorMap["code break"]!;
  const confColor =
    report.confidencePercent < 60
      ? "var(--conf-low)"
      : report.confidencePercent < 90
        ? "var(--conf-medium)"
        : "var(--conf-high)";

  const jobsHtml = report.jobs
    .map((job) => {
      const statusClass = job.status === "fail" ? "status-fail" : "status-pass";
      const statusText = job.status === "fail" ? "FAIL" : "PASS";
      return `        <tr>
          <td>${escapeHtml(job.name)}</td>
          <td class="${statusClass}">${statusText}</td>
          <td><span class="exit-code">${job.exitCode === null ? "N/A" : job.exitCode}</span></td>
          <td>${escapeHtml(job.duration)}</td>
        </tr>`;
    })
    .join("\n");

  const errorsHtml = report.errors
    .map((error) => {
      const detail = error.filepath ?? error.category;
      const detailHtml = detail ? `\n<span class="filepath">${escapeHtml(detail)}</span>` : "";
      return `    <div class="error-block">${escapeHtml(error.message)}${detailHtml}</div>`;
    })
    .join("\n");

  const suspectsHtml = report.suspects
    .map((suspect) => {
      const filesHtml = (suspect.files ?? [])
        .map((file) => `          <span>${escapeHtml(file)}</span>`)
        .join("\n");
      const reasonHtml = suspect.reason
        ? `\n        <div class="suspect-reason">${escapeHtml(suspect.reason)}</div>`
        : "";
      const dateHtml = suspect.date ? ` &middot; ${escapeHtml(suspect.date)}` : "";

      return `    <div class="suspect-card">
      <div class="suspect-rank">#${suspect.rank}</div>
      <div class="suspect-info">
        <span class="suspect-sha">${escapeHtml(suspect.sha)}</span>
        <div class="suspect-message">${escapeHtml(suspect.message)}</div>${reasonHtml}
        <div class="suspect-author">${escapeHtml(suspect.author)}${dateHtml}</div>
        <div class="suspect-files">
${filesHtml}
        </div>
      </div>
    </div>`;
    })
    .join("\n");

  const suspectsCardHtml = report.suspects.length > 0
    ? `  <!-- Suspects -->
  <div class="card">
    <div class="card-title">Suspect Commits</div>
${suspectsHtml}
  </div>`
    : "";

  const fixCommandHtml = report.fixCommand
    ? `\n        <code class="fix-command">${escapeHtml(report.fixCommand)}</code>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>CI Triage Report — ${escapeHtml(report.title)}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=DM+Sans:wght@400;500;600;700&display=swap');

  :root {
    --bg-primary: #0a0e14;
    --bg-secondary: #111820;
    --bg-tertiary: #1a2230;
    --bg-card: #151d28;
    --border: #243040;
    --text-primary: #e6edf3;
    --text-secondary: #8b9eb0;
    --text-muted: #5a6d7f;

    --code-break: #ff4757;
    --code-break-bg: rgba(255, 71, 87, 0.08);
    --code-break-border: rgba(255, 71, 87, 0.25);
    --intermittent: #ffa502;
    --intermittent-bg: rgba(255, 165, 2, 0.08);
    --intermittent-border: rgba(255, 165, 2, 0.25);
    --environment: #2ed573;
    --environment-bg: rgba(46, 213, 115, 0.08);
    --environment-border: rgba(46, 213, 115, 0.25);
    --infra: #3b82f6;
    --infra-bg: rgba(59, 130, 246, 0.08);
    --infra-border: rgba(59, 130, 246, 0.25);

    --conf-high: #2ed573;
    --conf-medium: #ffa502;
    --conf-low: #ff4757;

    --accent: ${colors.accent};
    --accent-bg: ${colors.bg};
    --accent-border: ${colors.border};
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    font-family: 'DM Sans', -apple-system, sans-serif;
    background: var(--bg-primary);
    color: var(--text-primary);
    line-height: 1.6;
    min-height: 100vh;
  }

  .container { max-width: 900px; margin: 0 auto; padding: 40px 24px 80px; }

  .header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 24px;
    margin-bottom: 40px;
    padding-bottom: 32px;
    border-bottom: 1px solid var(--border);
  }

  .header-left { flex: 1; }

  .header-tag {
    font-family: 'Space Mono', monospace;
    font-size: 11px;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: var(--text-muted);
    margin-bottom: 12px;
  }

  .header-title {
    font-size: 28px;
    font-weight: 700;
    letter-spacing: -0.5px;
    margin-bottom: 8px;
  }

  .header-meta {
    font-size: 14px;
    color: var(--text-secondary);
    display: flex;
    gap: 20px;
    flex-wrap: wrap;
  }

  .header-meta span { display: flex; align-items: center; gap: 6px; }
  .header-meta .dot { width: 4px; height: 4px; border-radius: 50%; background: var(--text-muted); }

  .badge-container {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 12px;
    flex-shrink: 0;
  }

  .classification-badge {
    font-family: 'Space Mono', monospace;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 1.5px;
    padding: 10px 20px;
    border-radius: 6px;
    border: 1px solid var(--accent-border);
    background: var(--accent-bg);
    color: var(--accent);
    text-transform: uppercase;
    position: relative;
    overflow: hidden;
  }

  .classification-badge::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 3px;
    background: var(--accent);
  }

  .confidence-meter {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .confidence-bar {
    width: 120px;
    height: 6px;
    background: var(--bg-tertiary);
    border-radius: 3px;
    overflow: hidden;
  }

  .confidence-fill {
    height: 100%;
    border-radius: 3px;
    transition: width 0.8s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .confidence-label {
    font-family: 'Space Mono', monospace;
    font-size: 12px;
    font-weight: 700;
  }

  .card {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 24px;
    margin-bottom: 16px;
  }

  .card-title {
    font-family: 'Space Mono', monospace;
    font-size: 11px;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: var(--text-muted);
    margin-bottom: 16px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .card-title::before {
    content: '';
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: var(--accent);
    opacity: 0.6;
  }

  .summary-text {
    font-size: 16px;
    line-height: 1.7;
    color: var(--text-primary);
  }

  .jobs-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }

  .jobs-table th {
    font-family: 'Space Mono', monospace;
    font-size: 11px;
    letter-spacing: 1px;
    text-transform: uppercase;
    color: var(--text-muted);
    text-align: left;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border);
  }

  .jobs-table td {
    padding: 10px 12px;
    border-bottom: 1px solid rgba(36, 48, 64, 0.5);
    color: var(--text-secondary);
  }

  .jobs-table .status-fail {
    font-family: 'Space Mono', monospace;
    font-size: 12px;
    color: var(--code-break);
    font-weight: 700;
  }

  .jobs-table .status-pass {
    font-family: 'Space Mono', monospace;
    font-size: 12px;
    color: var(--environment);
  }

  .exit-code {
    font-family: 'Space Mono', monospace;
    font-size: 12px;
    background: var(--bg-tertiary);
    padding: 2px 8px;
    border-radius: 3px;
    color: var(--text-secondary);
  }

  .error-block {
    background: var(--bg-primary);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 16px;
    margin-bottom: 12px;
    font-family: 'Space Mono', monospace;
    font-size: 13px;
    line-height: 1.5;
    color: var(--code-break);
    overflow-x: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .error-block .filepath {
    color: var(--text-muted);
    font-size: 12px;
    display: block;
    margin-top: 6px;
  }

  .suspect-card {
    background: var(--bg-primary);
    border: 1px solid var(--accent-border);
    border-left: 3px solid var(--accent);
    border-radius: 6px;
    padding: 16px 20px;
    margin-bottom: 12px;
    display: flex;
    align-items: flex-start;
    gap: 16px;
  }

  .suspect-rank {
    font-family: 'Space Mono', monospace;
    font-size: 20px;
    font-weight: 700;
    color: var(--accent);
    opacity: 0.5;
    min-width: 28px;
  }

  .suspect-info { flex: 1; }

  .suspect-sha {
    font-family: 'Space Mono', monospace;
    font-size: 13px;
    color: var(--accent);
    background: var(--accent-bg);
    padding: 2px 8px;
    border-radius: 3px;
    display: inline-block;
    margin-bottom: 6px;
  }

  .suspect-message {
    font-size: 14px;
    color: var(--text-primary);
    margin-bottom: 4px;
  }

  .suspect-reason {
    font-size: 13px;
    color: var(--text-secondary);
    margin-bottom: 4px;
  }

  .suspect-author {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .suspect-files {
    font-family: 'Space Mono', monospace;
    font-size: 12px;
    color: var(--text-muted);
    margin-top: 8px;
  }

  .suspect-files span {
    display: inline-block;
    background: var(--bg-tertiary);
    padding: 2px 8px;
    border-radius: 3px;
    margin: 2px 4px 2px 0;
  }

  .fix-box {
    background: var(--environment-bg);
    border: 1px solid var(--environment-border);
    border-radius: 6px;
    padding: 16px 20px;
    font-size: 14px;
    color: var(--environment);
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  .fix-icon { font-size: 18px; flex-shrink: 0; margin-top: 1px; }

  .fix-command {
    font-family: 'Space Mono', monospace;
    font-size: 13px;
    background: var(--bg-primary);
    padding: 8px 12px;
    border-radius: 4px;
    margin-top: 8px;
    color: var(--text-primary);
    display: block;
  }

  .footer {
    margin-top: 48px;
    padding-top: 24px;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .footer-brand {
    font-family: 'Space Mono', monospace;
    font-size: 12px;
    color: var(--text-muted);
    letter-spacing: 1px;
  }

  .footer-timestamp {
    font-family: 'Space Mono', monospace;
    font-size: 11px;
    color: var(--text-muted);
  }

  @media (max-width: 600px) {
    .header { flex-direction: column; }
    .badge-container { align-items: flex-start; flex-direction: row; }
    .header-meta { flex-direction: column; gap: 4px; }
  }
</style>
</head>
<body>

<div class="container">

  <!-- Header -->
  <div class="header">
    <div class="header-left">
      <div class="header-tag">CI Triage Report</div>
      <h1 class="header-title">${escapeHtml(report.title)}</h1>
      <div class="header-meta">
        <span>${escapeHtml(report.repo)}</span>
        <span class="dot"></span>
        <span>Run ${escapeHtml(report.runId)}</span>
        <span class="dot"></span>
        <span>${escapeHtml(report.branch)}</span>
        <span class="dot"></span>
        <span>${escapeHtml(report.sha)}</span>
      </div>
    </div>
    <div class="badge-container">
      <div class="classification-badge">${escapeHtml(report.classificationLabel)}</div>
      <div class="confidence-meter">
        <div class="confidence-bar">
          <div class="confidence-fill" style="width: ${report.confidencePercent}%; background: ${confColor};"></div>
        </div>
        <span class="confidence-label" style="color: ${confColor};">${escapeHtml(report.confidence)}</span>
      </div>
    </div>
  </div>

  <!-- Summary -->
  <div class="card">
    <div class="card-title">Summary</div>
    <p class="summary-text">${escapeHtml(report.summary)}</p>
  </div>

  <!-- CI Jobs -->
  <div class="card">
    <div class="card-title">CI Jobs</div>
    <table class="jobs-table">
      <thead>
        <tr><th>Job</th><th>Status</th><th>Exit</th><th>Duration</th></tr>
      </thead>
      <tbody>
${jobsHtml}
      </tbody>
    </table>
  </div>

  <!-- Errors -->
  <div class="card">
    <div class="card-title">Errors Extracted</div>
${errorsHtml}
  </div>

${suspectsCardHtml}

  <!-- Suggested Fix -->
  <div class="card">
    <div class="card-title">Suggested Fix</div>
    <div class="fix-box">
      <span class="fix-icon">&#9889;</span>
      <div>
        ${escapeHtml(report.fixDescription)}${fixCommandHtml}
      </div>
    </div>
  </div>

  <!-- Footer -->
  <div class="footer">
    <span class="footer-brand">CI CULPRIT SCOUT</span>
    <span class="footer-timestamp">${escapeHtml(report.timestamp)}</span>
  </div>

</div>

</body>
</html>`;
}

export async function main(): Promise<void> {
  const outputPath = process.argv[2];
  if (!outputPath) {
    console.error("Usage: echo '<json>' | bun run generate-report.ts <output-path>");
    process.exit(1);
  }

  const input = await Bun.stdin.text();
  let parsed: GenerateReportInput;

  try {
    parsed = JSON.parse(input);
  } catch {
    console.error("Invalid JSON on stdin");
    process.exit(1);
  }

  const html = renderGenerateReportHtml(normalizeGenerateReportInput(parsed));
  const resolvedOutput = resolve(outputPath);
  await Bun.write(resolvedOutput, html);
  console.log(`Report written to ${resolvedOutput}`);
}

if (import.meta.main) {
  await main();
}

function normalizeClassification(
  classification: GenerateReportInput["classification"]
): NormalizedGenerateReport["classification"] {
  const raw = String(classification ?? "").toLowerCase().trim().replace(/[_\s]+/g, "-");

  if (raw === "infra" || raw === "intermittent" || raw === "environment") {
    return raw;
  }

  return "code-break";
}

function normalizeConfidenceLabel(confidence: GenerateReportInput["confidence"]): string {
  return String(confidence ?? "medium").trim() || "medium";
}

function confidenceToPercent(confidence: GenerateReportInput["confidence"]): number {
  const raw = String(confidence ?? "").trim();
  const parsed = Number.parseInt(raw.replace("%", ""), 10);
  if (!Number.isNaN(parsed)) {
    return Math.max(0, Math.min(100, parsed));
  }

  return CONFIDENCE_PERCENT[raw.toLowerCase()] ?? 50;
}

function normalizeJobs(input: GenerateReportInput): GenerateReportJob[] {
  if (input.jobs && input.jobs.length > 0) {
    return input.jobs;
  }

  return (input.failedJobs ?? []).map((job) => ({
    name: job.name,
    status: "fail",
    exitCode: job.exitCode,
    duration: "N/A",
  }));
}

function normalizeErrors(errors: GenerateReportError[]): GenerateReportError[] {
  return errors.map((error) => ({
    message: error.message,
    filepath: error.filepath,
    category: error.category,
  }));
}

function normalizeSuspects(suspects: GenerateReportSuspect[]): NormalizedSuspect[] {
  return suspects.map((suspect, index) => ({
    rank: suspect.rank ?? index + 1,
    sha: suspect.sha,
    message: suspect.message,
    author: suspect.author,
    date: suspect.date ?? "",
    files: suspect.files ?? [],
    reason: suspect.reason ?? "",
  }));
}

function escapeHtml(str: string): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
