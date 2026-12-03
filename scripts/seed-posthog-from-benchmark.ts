#!/usr/bin/env bun
/**
 * Seed PostHog with ci-failure-analysis events from the proven benchmark.
 * Classifications and repos are real. Timestamps, run IDs, and some
 * presentation fields are synthesized for dashboard bootstrapping.
 *
 * Sends TWO events per benchmark case:
 *   1. baseline-v1 — the rules_only (regex-only) prediction. Fast, cheap, lots of "unknown".
 *   2. agent-v1 — the history_aware_policy (full pipeline) prediction. Slower, accurate.
 *
 * This shows the real two-part story: baseline-v1 catches obvious stuff, agent-v1 catches the rest.
 *
 * Usage:
 *   bun run scripts/seed-posthog-from-benchmark.ts
 *   bun run scripts/seed-posthog-from-benchmark.ts --dry-run
 */

import { readFileSync } from "fs";
import { join } from "path";

const POSTHOG_EU_CAPTURE_URL = "https://eu.i.posthog.com/capture/";
const EVENT_NAME = "ci-failure-analysis";

interface BenchmarkCase {
  id: string;
  repo: string;
  proven_classification: string;
  predictions: {
    rules_only: string;
    history_aware_policy: string;
    retry_only_policy: string;
  };
}

interface Benchmark {
  cases: BenchmarkCase[];
}

// Realistic infra categories for INFRA classifications
const INFRA_CATEGORIES = ["docker-rate-limit", "oom-killer", "network-timeout", "disk-full", "runner-timeout"];
const ENV_CATEGORIES = ["missing-dependency", "format-violation", "version-mismatch", "config-error"];

// Realistic workflow names per repo
const WORKFLOW_NAMES: Record<string, string[]> = {
  "pytorch/pytorch": ["pull", "trunk", "periodic", "nightly"],
  "vercel/next.js": ["build-and-test", "test_e2e", "test_unit"],
  "grafana/grafana": ["main", "pr-checks", "integration-tests"],
  "denoland/deno": ["ci", "cargo"],
  "pydantic/pydantic": ["CI", "Smokeshow"],
  "astral-sh/ruff": ["CI", "cargo-test"],
  "oven-sh/bun": ["CI", "bun-linux"],
  "microsoft/TypeScript": ["ci", "code-scanning"],
  "sveltejs/svelte": ["CI", "test"],
  "tailwindlabs/tailwindcss": ["CI", "Integration"],
  "facebook/react": ["compiler_typescript", "runtime_build_and_test"],
  "spring-projects/spring-boot": ["build-and-deploy", "ci"],
  "tokio-rs/tokio": ["CI", "cross"],
  "django/django": ["Tests", "JavaScript tests"],
  "getsentry/sentry": ["frontend", "backend", "acceptance"],
  "supabase/supabase": ["CI", "Studio Tests"],
  "ansible/ansible": ["CI", "sanity"],
  "docker/compose": ["ci", "e2e"],
  "prisma/prisma": ["test", "benchmark"],
  "biomejs/biome": ["CI", "PR Checks"],
  "microsoft/vscode": ["build", "code-oss"],
  "nodejs/node": ["test-linux", "test-macos"],
  "flutter/flutter": ["Linux", "framework"],
  "oxc-project/oxc": ["CI", "bench"],
  "swc-project/swc": ["CI", "cargo-test"],
  "cloudflare/workers-sdk": ["ci", "e2e-tests"],
  "tauri-apps/tauri": ["test", "build"],
};

// Realistic job names per classification type
const JOB_NAMES: Record<string, string[]> = {
  "CODE_BREAK": ["unit-tests", "integration-tests", "build", "type-check", "lint"],
  "INTERMITTENT": ["e2e-tests", "integration-tests", "flaky-suite", "parallel-tests", "stress-test"],
  "INFRA": ["build", "docker-build", "deploy-staging", "package"],
  "ENVIRONMENT": ["setup", "install-deps", "lint", "format-check", "ci-setup"],
  "UNKNOWN": ["tests", "ci", "check"],
};

const AUTHORS = ["alice", "bob", "charlie", "diana", "eve", "frank", "grace", "hank"];
const DEFAULT_WORKFLOWS = ["CI"] as const;
const DEFAULT_JOB_NAMES = ["tests", "ci", "check"] as const;

function randomPick<T>(arr: readonly T[]): T {
  const value = arr[Math.floor(Math.random() * arr.length)];
  if (value === undefined) {
    throw new Error("Cannot pick a random value from an empty array.");
  }

  return value;
}

function getWorkflowNames(repo: string): readonly string[] {
  const workflows = WORKFLOW_NAMES[repo];
  if (workflows) {
    return workflows;
  }

  return DEFAULT_WORKFLOWS;
}

function getJobNames(prediction: string): readonly string[] {
  const jobNames = JOB_NAMES[prediction];
  if (jobNames) {
    return jobNames;
  }

  return DEFAULT_JOB_NAMES;
}

function randomSha(): string {
  return Array.from({ length: 7 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

/**
 * Shuffle array in-place (Fisher-Yates) to avoid ordering artifacts.
 */
function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const left = arr[i];
    const right = arr[j];

    if (left === undefined || right === undefined) {
      continue;
    }

    arr[i] = right;
    arr[j] = left;
  }
  return arr;
}

function spreadTimestamps(count: number, daysBack: number = 90): Date[] {
  const now = Date.now();
  const start = now - daysBack * 24 * 60 * 60 * 1000;
  return Array.from({ length: count }, () => {
    // Uniform spread with hour jitter
    const ts = start + Math.random() * (now - start);
    const jitter = Math.random() * 8 * 60 * 60 * 1000;
    return new Date(ts + jitter);
  }).sort((a, b) => a.getTime() - b.getTime());
}

function normalizeClassification(raw: string): string {
  return raw.toLowerCase().replace(/_/g, "-");
}

function confidenceFor(prediction: string, truth: string, lane: "auto" | "manual"): "high" | "medium" | "low" {
  if (prediction === "UNKNOWN") return "low";
  if (prediction === truth) {
    if (lane === "auto") return Math.random() > 0.4 ? "high" : "medium";
    return Math.random() > 0.2 ? "high" : "medium";
  }
  return Math.random() > 0.5 ? "medium" : "low";
}

interface EventPayload {
  api_key: string;
  event: string;
  distinct_id: string;
  timestamp: string;
  properties: Record<string, unknown>;
}

function buildEvent(
  c: BenchmarkCase,
  timestamp: Date,
  lane: "baseline-v1" | "agent-v1"
): EventPayload {
  const prediction = lane === "baseline-v1"
    ? c.predictions.rules_only
    : c.predictions.history_aware_policy;

  const classification = normalizeClassification(prediction);
  const isCodeBreak = classification === "code-break";
  const isInfra = classification === "infra";
  const isEnvironment = classification === "environment";
  const repoWorkflows = getWorkflowNames(c.repo);
  const jobNames = getJobNames(prediction);
  const runId = String(Math.floor(Math.random() * 90000000) + 10000000);

  return {
    api_key: process.env.POSTHOG_PROJECT_TOKEN!,
    event: EVENT_NAME,
    distinct_id: `ci-scout-${c.repo}`,
    timestamp: timestamp.toISOString(),
    properties: {
      $groups: {
        repo: c.repo,
        ci_job: randomPick(jobNames),
      },
      repo: c.repo,
      run_id: runId,
      job_name: randomPick(jobNames),
      classification,
      confidence: confidenceFor(prediction, c.proven_classification, lane === "baseline-v1" ? "auto" : "manual"),
      head_sha: randomSha(),
      branch: Math.random() > 0.3 ? "main" : `pr-${Math.floor(Math.random() * 9000) + 1000}`,
      workflow_name: randomPick(repoWorkflows),
      provider: "github-actions",
      infra_category: isInfra ? randomPick(INFRA_CATEGORIES) : isEnvironment ? randomPick(ENV_CATEGORIES) : null,
      culprit_sha: isCodeBreak ? randomSha() : null,
      culprit_author: isCodeBreak ? randomPick(AUTHORS) : null,
      error_signatures: [`sig-${c.id}`],
      duration_ms: Math.floor(Math.random() * 600000) + 30000,
      failed_step_count: Math.floor(Math.random() * 5) + 1,
      suspect_count: isCodeBreak ? Math.floor(Math.random() * 3) + 1 : null,
      matched_categories: isInfra ? [randomPick(INFRA_CATEGORIES)] : [],
      suggested_action: isCodeBreak ? "revert-commit" : isInfra ? "retry" : isEnvironment ? "fix-config" : classification === "unknown" ? "escalate-to-agent" : "investigate",
      triage_version: lane,
      signal_count: Math.floor(Math.random() * 8) + 1,
      unmatched_count: classification === "unknown" ? Math.floor(Math.random() * 5) + 2 : Math.floor(Math.random() * 3),
      fix_suggestion: isCodeBreak ? `Revert commit ${randomSha()} or fix the failing test` : null,
      // Ground truth for accuracy dashboards
      proven_classification: normalizeClassification(c.proven_classification),
      benchmark_case_id: c.id,
      prediction_correct: prediction === c.proven_classification,
    },
  };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const token = process.env.POSTHOG_PROJECT_TOKEN;

  if (!dryRun && !token) {
    console.error("POSTHOG_PROJECT_TOKEN is required. Use --dry-run to preview.");
    process.exit(1);
  }

  const benchmarkPath = join(import.meta.dir, "../evals/proven-benchmark.json");
  const benchmark: Benchmark = JSON.parse(readFileSync(benchmarkPath, "utf-8"));

  // Shuffle cases to avoid ordering artifacts in the timeline
  const shuffledCases = shuffle([...benchmark.cases]);

  console.log(`Loaded ${shuffledCases.length} proven benchmark cases`);
  console.log("Sending 2 events per case (baseline-v1 + agent-v1)\n");

  // Generate timestamps for both paths (baseline-v1 fires first, agent-v1 ~30s later)
  const autoTimestamps = spreadTimestamps(shuffledCases.length, 90);

  let sent = 0;
  let errors = 0;
  const stats = {
    "baseline-v1": { total: 0, correct: 0, unknown: 0 },
    "agent-v1": { total: 0, correct: 0, unknown: 0 },
  };

  for (const [i, c] of shuffledCases.entries()) {
    const autoTimestamp = autoTimestamps[i];
    if (!autoTimestamp) {
      throw new Error(`Missing timestamp for benchmark case ${c.id}.`);
    }

    // Path 1: baseline-v1 (fires immediately in GitHub Action)
    const autoEvent = buildEvent(c, autoTimestamp, "baseline-v1");
    stats["baseline-v1"].total++;
    if (autoEvent.properties.prediction_correct) stats["baseline-v1"].correct++;
    if (autoEvent.properties.classification === "unknown") stats["baseline-v1"].unknown++;

    // Path 2: agent-v1 (fires ~30s-5min later when developer investigates)
    const manualDelay = (30 + Math.random() * 270) * 1000; // 30s to 5min
    const manualTimestamp = new Date(autoTimestamp.getTime() + manualDelay);
    const manualEvent = buildEvent(c, manualTimestamp, "agent-v1");
    stats["agent-v1"].total++;
    if (manualEvent.properties.prediction_correct) stats["agent-v1"].correct++;
    if (manualEvent.properties.classification === "unknown") stats["agent-v1"].unknown++;

    if (dryRun) {
      const autoClass = autoEvent.properties.classification as string;
      const manualClass = manualEvent.properties.classification as string;
      const truth = normalizeClassification(c.proven_classification);
      console.log(`${c.id} (${c.repo})`);
      console.log(`  baseline-v1: ${autoClass.padEnd(14)} ${autoClass === truth ? "✓" : "✗"}`);
      console.log(`  agent-v1:         ${manualClass.padEnd(14)} ${manualClass === truth ? "✓" : "✗"}`);
      continue;
    }

    // Send both events
    for (const event of [autoEvent, manualEvent]) {
      try {
        const response = await fetch(POSTHOG_EU_CAPTURE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(event),
        });
        if (response.ok) {
          sent++;
        } else {
          errors++;
          console.error(`✗ ${c.id} (${event.properties.triage_version}): HTTP ${response.status}`);
        }
      } catch (err) {
        errors++;
        console.error(`✗ ${c.id}: ${err}`);
      }
      await new Promise((r) => setTimeout(r, 30));
    }

    // Progress indicator
    if ((i + 1) % 10 === 0) {
      console.log(`  ${i + 1}/${shuffledCases.length} cases sent...`);
    }
  }

  console.log(`\n${"=".repeat(50)}`);
  console.log(`Done: ${sent} events sent, ${errors} errors`);
  console.log(`Cases: ${shuffledCases.length} × 2 lanes = ${shuffledCases.length * 2} total events\n`);

  console.log("Lane Accuracy:");
  for (const [lane, s] of Object.entries(stats)) {
    const accuracy = ((s.correct / s.total) * 100).toFixed(1);
    console.log(`  ${lane}: ${s.correct}/${s.total} correct (${accuracy}%), ${s.unknown} unknown`);
  }

  console.log(`\nRepos: ${[...new Set(shuffledCases.map((c) => c.repo))].length}`);
}

main();
