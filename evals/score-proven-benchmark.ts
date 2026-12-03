#!/usr/bin/env bun

import { readFileSync } from "fs";
import { parseArgs } from "util";

export type BenchmarkMethod =
  | "rules_only"
  | "history_aware_policy"
  | "retry_only_policy";

export type BenchmarkClassification = "CODE_BREAK" | "INTERMITTENT" | "ENVIRONMENT" | "INFRA" | "UNKNOWN";

interface GroundTruthCase {
  id: string;
  repo: string;
  proven_classification: Exclude<BenchmarkClassification, "UNKNOWN">;
  failed_run_id?: number | null;
  fix_run_id?: number | null;
}

interface GroundTruthFile {
  description: string;
  generated: string;
  methodology: string[];
  cases: GroundTruthCase[];
  summary: Record<string, unknown>;
}

interface BenchmarkMethodMeta {
  label: string;
  description: string;
}

interface BenchmarkCase {
  id: string;
  repo: string;
  proven_classification: Exclude<BenchmarkClassification, "UNKNOWN">;
  predictions: Record<BenchmarkMethod, BenchmarkClassification>;
}

interface BenchmarkManifest {
  description: string;
  canonical_method: BenchmarkMethod;
  methods: Record<BenchmarkMethod, BenchmarkMethodMeta>;
  cases: BenchmarkCase[];
}

type EvidenceAvailability = "failed_run_id" | "fix_run_only" | "historical_doc_only";

interface MethodClassSummary {
  total: number;
  correct: number;
}

interface MethodScore {
  key: BenchmarkMethod;
  label: string;
  description: string;
  total: number;
  correct: number;
  accuracyPct: number;
  byClass: Record<Exclude<BenchmarkClassification, "UNKNOWN">, MethodClassSummary>;
  misses: string[];
}

export interface ScoreSummary {
  description: string;
  canonicalMethod: BenchmarkMethod;
  corpusSize: number;
  benchmarkSize: number;
  availability: Record<EvidenceAvailability, number>;
  methods: MethodScore[];
}

const DEFAULT_MANIFEST_URL = new URL("./proven-benchmark.json", import.meta.url);
const DEFAULT_GROUND_TRUTH_URL = new URL("./proven-ground-truth.json", import.meta.url);

function readJsonFile<T>(url: URL): T {
  return JSON.parse(readFileSync(url, "utf8")) as T;
}

function percent(correct: number, total: number): number {
  return Number(((correct / total) * 100).toFixed(1));
}

function classifyAvailability(caseData: GroundTruthCase): EvidenceAvailability {
  if (caseData.failed_run_id) {
    return "failed_run_id";
  }

  if (caseData.fix_run_id) {
    return "fix_run_only";
  }

  return "historical_doc_only";
}

export function loadBenchmarkInputs(
  manifestUrl: URL = DEFAULT_MANIFEST_URL,
  groundTruthUrl: URL = DEFAULT_GROUND_TRUTH_URL
): { manifest: BenchmarkManifest; groundTruth: GroundTruthFile } {
  return {
    manifest: readJsonFile<BenchmarkManifest>(manifestUrl),
    groundTruth: readJsonFile<GroundTruthFile>(groundTruthUrl),
  };
}

function validateBenchmark(
  manifest: BenchmarkManifest,
  groundTruth: GroundTruthFile
): Map<string, GroundTruthCase> {
  const groundTruthById = new Map(groundTruth.cases.map((item) => [item.id, item]));
  const errors: string[] = [];

  for (const item of manifest.cases) {
    const groundTruthCase = groundTruthById.get(item.id);

    if (!groundTruthCase) {
      errors.push(`Benchmark case ${item.id} is missing from evals/proven-ground-truth.json.`);
      continue;
    }

    if (groundTruthCase.repo !== item.repo) {
      errors.push(
        `Benchmark case ${item.id} repo mismatch: manifest=${item.repo} ground-truth=${groundTruthCase.repo}.`
      );
    }

    if (groundTruthCase.proven_classification !== item.proven_classification) {
      errors.push(
        `Benchmark case ${item.id} classification mismatch: manifest=${item.proven_classification} ground-truth=${groundTruthCase.proven_classification}.`
      );
    }
  }

  if (!manifest.methods[manifest.canonical_method]) {
    errors.push(`Canonical method ${manifest.canonical_method} is not defined in manifest.methods.`);
  }

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }

  return groundTruthById;
}

function buildMethodScore(
  methodKey: BenchmarkMethod,
  meta: BenchmarkMethodMeta,
  cases: BenchmarkCase[]
): MethodScore {
  const byClass: Record<Exclude<BenchmarkClassification, "UNKNOWN">, MethodClassSummary> = {
    CODE_BREAK: { total: 0, correct: 0 },
    INTERMITTENT: { total: 0, correct: 0 },
    ENVIRONMENT: { total: 0, correct: 0 },
    INFRA: { total: 0, correct: 0 },
  };

  const misses: string[] = [];
  let correct = 0;

  for (const item of cases) {
    const predicted = item.predictions[methodKey];
    const expected = item.proven_classification;
    byClass[expected].total += 1;

    if (predicted === expected) {
      correct += 1;
      byClass[expected].correct += 1;
    } else {
      misses.push(`${item.id} (${predicted})`);
    }
  }

  return {
    key: methodKey,
    label: meta.label,
    description: meta.description,
    total: cases.length,
    correct,
    accuracyPct: percent(correct, cases.length),
    byClass,
    misses,
  };
}

function formatClassBreakdown(byClass: MethodScore["byClass"]): string {
  return [
    `${byClass.CODE_BREAK.correct}/${byClass.CODE_BREAK.total}`,
    `${byClass.INTERMITTENT.correct}/${byClass.INTERMITTENT.total}`,
    `${byClass.ENVIRONMENT.correct}/${byClass.ENVIRONMENT.total}`,
    `${byClass.INFRA.correct}/${byClass.INFRA.total}`,
  ].join(" | ");
}

export function scoreBenchmarkManifest(
  manifest: BenchmarkManifest,
  groundTruth: GroundTruthFile
): ScoreSummary {
  const groundTruthById = validateBenchmark(manifest, groundTruth);

  const availability: Record<EvidenceAvailability, number> = {
    failed_run_id: 0,
    fix_run_only: 0,
    historical_doc_only: 0,
  };

  for (const item of manifest.cases) {
    const groundTruthCase = groundTruthById.get(item.id);
    if (!groundTruthCase) {
      continue;
    }

    availability[classifyAvailability(groundTruthCase)] += 1;
  }

  const methods = (Object.keys(manifest.methods) as BenchmarkMethod[]).map((methodKey) =>
    buildMethodScore(methodKey, manifest.methods[methodKey], manifest.cases)
  );

  return {
    description: manifest.description,
    canonicalMethod: manifest.canonical_method,
    corpusSize: groundTruth.cases.length,
    benchmarkSize: manifest.cases.length,
    availability,
    methods,
  };
}

export function renderBenchmarkMarkdown(summary: ScoreSummary): string {
  const canonical = summary.methods.find((method) => method.key === summary.canonicalMethod);
  if (!canonical) {
    throw new Error(`Canonical method ${summary.canonicalMethod} is missing from summary.`);
  }

  const rows = summary.methods
    .map(
      (method) =>
        `| ${method.label}${method.key === summary.canonicalMethod ? " (canonical)" : ""} | ${method.correct}/${method.total} | ${method.accuracyPct}% | ${formatClassBreakdown(method.byClass)} |`
    )
    .join("\n");

  return [
    "# Proven Benchmark Scorecard",
    "",
    summary.description,
    "",
    `Canonical headline: **${canonical.accuracyPct}% (${canonical.correct}/${canonical.total})** via **${canonical.label}**.`,
    "",
    `Ground-truth corpus: ${summary.corpusSize} cases`,
    `Canonical benchmark subset: ${summary.benchmarkSize} documented cases`,
    `Backing evidence in current ground-truth file: ${summary.availability.failed_run_id} with failed run IDs, ${summary.availability.fix_run_only} with fix-run-only links, ${summary.availability.historical_doc_only} historical-only cases`,
    "",
    "| Method | Correct | Accuracy | CODE_BREAK | INTERMITTENT | ENVIRONMENT | INFRA |",
    "|--------|---------|----------|------------|--------------|-------------|-------|",
    rows,
  ].join("\n");
}

function main(): void {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      format: { type: "string", default: "markdown" },
    },
    strict: true,
  });

  const { manifest, groundTruth } = loadBenchmarkInputs();
  const summary = scoreBenchmarkManifest(manifest, groundTruth);

  if (values.format === "json") {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (values.format !== "markdown") {
    throw new Error(`Unsupported format: ${values.format}`);
  }

  console.log(renderBenchmarkMarkdown(summary));
}

if (import.meta.main) {
  main();
}
