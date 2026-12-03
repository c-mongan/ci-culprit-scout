#!/usr/bin/env bun

import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, resolve } from "path";

type ProofType = "revert" | "same_sha_retry" | "fix_commit" | "approval_gate";
type ProvenClassification = "CODE_BREAK" | "INTERMITTENT" | "ENVIRONMENT" | "INFRA";

interface BenchmarkCase {
  id: string;
  repo: string;
  proven_classification: ProvenClassification;
}

interface BenchmarkManifest {
  cases: BenchmarkCase[];
}

interface GroundTruthCase {
  id: string;
  repo: string;
  proof_type: ProofType;
  proven_classification: ProvenClassification;
  confidence?: string;
  evidence: string;
  notes?: string;
  failed_run_id?: number | null;
  failed_run_url?: string | null;
  passed_run_id?: number | null;
  passed_run_url?: string | null;
  fix_run_id?: number | null;
  fix_run_url?: string | null;
  github_url?: string | null;
  original_pr?: string | null;
  revert_pr?: string | null;
  fix_pr?: string | null;
}

interface GroundTruthFile {
  cases: GroundTruthCase[];
}

interface EvidenceLink {
  label: string;
  url: string;
}

interface EvidenceIndexCase {
  id: string;
  repo: string;
  proven_classification: ProvenClassification;
  proof_type: ProofType;
  confidence: string | null;
  failed_run_id: number | null;
  failed_run_url: string | null;
  passed_run_id: number | null;
  passed_run_url: string | null;
  fix_run_id: number | null;
  fix_run_url: string | null;
  github_url: string | null;
  evidence: string;
  notes: string | null;
  links: EvidenceLink[];
}

interface EvidenceIndex {
  description: string;
  generated: string;
  benchmark_size: number;
  source_files: {
    benchmark_manifest: string;
    ground_truth: string;
  };
  cases: EvidenceIndexCase[];
}

const ROOT = resolve(import.meta.dir, "..");
const BENCHMARK_PATH = resolve(ROOT, "evals/proven-benchmark.json");
const GROUND_TRUTH_PATH = resolve(ROOT, "evals/proven-ground-truth.json");
const OUTPUT_JSON_PATH = resolve(ROOT, "evals/proven-benchmark-evidence.json");
const OUTPUT_MD_PATH = resolve(ROOT, "docs/benchmark-evidence-index.md");

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function ensureDir(path: string): void {
  mkdirSync(dirname(path), { recursive: true });
}

function collectLinks(item: GroundTruthCase): EvidenceLink[] {
  const candidates: Array<[string, string | null | undefined]> = [
    ["failed run", item.failed_run_url],
    ["passed run", item.passed_run_url],
    ["fix run", item.fix_run_url],
    ["commit", item.github_url],
    ["original PR", item.original_pr],
    ["revert PR", item.revert_pr],
    ["fix PR", item.fix_pr],
  ];

  const seen = new Set<string>();
  const links: EvidenceLink[] = [];

  for (const [label, url] of candidates) {
    if (!url || seen.has(url)) {
      continue;
    }
    seen.add(url);
    links.push({ label, url });
  }

  return links;
}

function buildEvidenceIndex(
  manifest: BenchmarkManifest,
  groundTruth: GroundTruthFile
): EvidenceIndex {
  const groundTruthById = new Map(groundTruth.cases.map((item) => [item.id, item]));
  const cases: EvidenceIndexCase[] = manifest.cases.map((item) => {
    const source = groundTruthById.get(item.id);

    if (!source) {
      throw new Error(`Missing ground-truth case for benchmark case ${item.id}.`);
    }

    return {
      id: item.id,
      repo: item.repo,
      proven_classification: item.proven_classification,
      proof_type: source.proof_type,
      confidence: source.confidence ?? null,
      failed_run_id: source.failed_run_id ?? null,
      failed_run_url: source.failed_run_url ?? null,
      passed_run_id: source.passed_run_id ?? null,
      passed_run_url: source.passed_run_url ?? null,
      fix_run_id: source.fix_run_id ?? null,
      fix_run_url: source.fix_run_url ?? null,
      github_url: source.github_url ?? null,
      evidence: source.evidence,
      notes: source.notes ?? null,
      links: collectLinks(source),
    };
  });

  return {
    description:
      "Evidence index for the canonical 89-case benchmark subset. Each benchmark case is linked back to the public runs, commits, or PRs that support its proven classification.",
    generated: new Date().toISOString().slice(0, 10),
    benchmark_size: cases.length,
    source_files: {
      benchmark_manifest: "evals/proven-benchmark.json",
      ground_truth: "evals/proven-ground-truth.json",
    },
    cases,
  };
}

function formatLinks(links: EvidenceLink[]): string {
  if (links.length === 0) {
    return "none";
  }

  return links
    .map((link) => `[${link.label}](${link.url})`)
    .join(", ");
}

function buildMarkdown(index: EvidenceIndex): string {
  const lines: string[] = [];

  lines.push("# Benchmark Evidence Index");
  lines.push("");
  lines.push(index.description);
  lines.push("");
  lines.push(`Generated from \`${index.source_files.benchmark_manifest}\` and \`${index.source_files.ground_truth}\`.`);
  lines.push("");
  lines.push(`Benchmark cases indexed: **${index.benchmark_size}**.`);
  lines.push("");
  lines.push("| Case | Repo | Class | Proof | Links |");
  lines.push("|---|---|---|---|---|");

  for (const item of index.cases) {
    lines.push(
      `| \`${item.id}\` | \`${item.repo}\` | \`${item.proven_classification}\` | \`${item.proof_type}\` | ${formatLinks(item.links)} |`
    );
  }

  lines.push("");
  lines.push("Use the JSON companion file `evals/proven-benchmark-evidence.json` when you need the full evidence text, notes, and run IDs programmatically.");
  lines.push("");

  return lines.join("\n");
}

function main(): void {
  const manifest = readJson<BenchmarkManifest>(BENCHMARK_PATH);
  const groundTruth = readJson<GroundTruthFile>(GROUND_TRUTH_PATH);
  const index = buildEvidenceIndex(manifest, groundTruth);

  ensureDir(OUTPUT_JSON_PATH);
  ensureDir(OUTPUT_MD_PATH);

  writeFileSync(OUTPUT_JSON_PATH, `${JSON.stringify(index, null, 2)}\n`);
  writeFileSync(OUTPUT_MD_PATH, buildMarkdown(index));

  console.log(
    `Wrote ${index.cases.length} benchmark evidence entries to ${OUTPUT_JSON_PATH} and ${OUTPUT_MD_PATH}.`
  );
}

main();
