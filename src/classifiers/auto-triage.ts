import type { InfraMatch } from "../extractors/infra-signals";
import type { TriageEvent } from "../posthog/recorder";

export interface EnvironmentMatch {
  category: string;
  confidence: number;
  matchedText: string;
}

export interface AutoTriageDecisionInput {
  errorMessages: string[];
  infraMatches: InfraMatch[];
  failedStepCount: number;
  durationMs: number;
  intermittentEvidence: string[];
  codeBreakEvidence: string[];
  confidenceHint:
    | "strongly_intermittent"
    | "lean_intermittent"
    | "mixed"
    | "lean_code_break"
    | "insufficient_data";
  retrySignal?:
    | "PROVEN_INTERMITTENT"
    | "PERSISTENT_FAILURE"
    | "FIRST_ATTEMPT"
    | "INSUFFICIENT_DATA";
}

export interface AutoTriageDecision {
  classification: TriageEvent["classification"];
  confidence: TriageEvent["confidence"];
  infraCategory?: string;
  matchedCategories: string[];
  suggestedAction: string;
  fixSuggestion?: string;
  signalCount: number;
  unmatchedCount: number;
}

interface EnvironmentPattern {
  pattern: RegExp;
  category:
    | "missing-dependency"
    | "missing-command"
    | "formatter"
    | "dependency-resolution"
    | "local-service";
  confidence: number;
}

const ENVIRONMENT_PATTERNS: EnvironmentPattern[] = [
  {
    pattern: /module not found|cannot find module|no module named/i,
    category: "missing-dependency",
    confidence: 0.95,
  },
  {
    pattern: /missing script:|command not found|not recognized as an internal or external command|executable file not found/i,
    category: "missing-command",
    confidence: 0.9,
  },
  {
    pattern: /would reformat|prettier check failed|eslint found|ruff check|black.*would reformat|cargo fmt --check|go fmt/i,
    category: "formatter",
    confidence: 0.95,
  },
  {
    pattern: /could not find a version that satisfies the requirement|no matching distribution found|only has wheels for|requires python|dependency resolution|unable to resolve dependency tree|peer dep/i,
    category: "dependency-resolution",
    confidence: 0.9,
  },
  {
    pattern: /ECONNREFUSED.*(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1)|(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1).*ECONNREFUSED/i,
    category: "local-service",
    confidence: 0.8,
  },
];

export function classifyEnvironment(errorMessages: string[]): EnvironmentMatch[] {
  const matches: EnvironmentMatch[] = [];

  for (const error of errorMessages) {
    for (const pattern of ENVIRONMENT_PATTERNS) {
      const match = error.match(pattern.pattern);
      if (!match) continue;

      matches.push({
        category: pattern.category,
        confidence: pattern.confidence,
        matchedText: match[0],
      });
      break;
    }
  }

  return matches;
}

export function buildAutoTriageDecision(
  input: AutoTriageDecisionInput
): AutoTriageDecision {
  const infraCategories = unique(input.infraMatches.map((match) => match.category));
  const environmentMatches = classifyEnvironment(input.errorMessages);
  const environmentCategories = unique(environmentMatches.map((match) => match.category));
  const matchedCategories = unique([...infraCategories, ...environmentCategories]);
  const signalCount =
    input.infraMatches.length +
    input.intermittentEvidence.length +
    input.codeBreakEvidence.length +
    environmentMatches.length;

  if (input.retrySignal === "PROVEN_INTERMITTENT") {
    return {
      classification: "intermittent",
      confidence: "high",
      matchedCategories,
      suggestedAction: "Retry the job and inspect flaky tests or nondeterministic setup around the failing step.",
      fixSuggestion: "Stabilize the flaky test or setup path before treating this as a code regression.",
      signalCount,
      unmatchedCount: input.errorMessages.length,
    };
  }

  if (environmentMatches.length > 0) {
    const topCategory = environmentMatches[0]?.category;
    return {
      classification: "environment",
      confidence: environmentMatches.some((match) => match.confidence >= 0.9) ? "high" : "medium",
      matchedCategories,
      suggestedAction: environmentSuggestedAction(topCategory),
      fixSuggestion: environmentFixSuggestion(topCategory),
      signalCount,
      unmatchedCount: Math.max(0, input.errorMessages.length - environmentMatches.length),
    };
  }

  if (input.infraMatches.length > 0) {
    return {
      classification: "infra",
      confidence: input.infraMatches.some((match) => match.confidence >= 0.9) ? "high" : "medium",
      infraCategory: input.infraMatches[0]?.category,
      matchedCategories,
      suggestedAction: "Retry the failed job. If it keeps failing, inspect runner health or the external service it depends on.",
      fixSuggestion: "Stabilize the external dependency or CI runner before rerunning the build.",
      signalCount,
      unmatchedCount: input.errorMessages.length - input.infraMatches.length,
    };
  }

  if (
    input.confidenceHint === "strongly_intermittent" ||
    input.confidenceHint === "lean_intermittent"
  ) {
    return {
      classification: "intermittent",
      confidence:
        input.confidenceHint === "strongly_intermittent" ? "high" : "medium",
      matchedCategories,
      suggestedAction: "Retry the job and inspect flaky tests or nondeterministic setup around the failing step.",
      fixSuggestion: "Stabilize the flaky test or setup path before treating this as a code regression.",
      signalCount,
      unmatchedCount: input.errorMessages.length,
    };
  }

  return {
    classification: "unknown",
    confidence: "low",
    matchedCategories,
    suggestedAction:
      input.failedStepCount > 0
        ? "No deterministic root cause was proven. Inspect the failing step output and recent changes to determine the cause."
        : "No deterministic root cause was proven. Inspect the run logs and recent changes to determine the cause.",
    fixSuggestion: "Escalate this failure to agent investigation or review the error output manually.",
    signalCount,
    unmatchedCount: input.errorMessages.length,
  };
}

function environmentSuggestedAction(category: EnvironmentMatch["category"] | undefined): string {
  switch (category) {
    case "missing-dependency":
      return "Fix the missing dependency in the CI environment, then rerun the job.";
    case "missing-command":
      return "Install or expose the missing tool/command in CI before rerunning.";
    case "formatter":
      return "Apply the required formatting or lint fix, then rerun the check.";
    case "dependency-resolution":
      return "Fix the dependency or platform mismatch in CI, then rerun the job.";
    case "local-service":
      return "Fix the local service startup/configuration in CI before rerunning.";
    default:
      return "Fix the CI environment or tooling mismatch, then rerun the job.";
  }
}

function environmentFixSuggestion(category: EnvironmentMatch["category"] | undefined): string {
  switch (category) {
    case "missing-dependency":
      return "Add the missing package to the project or test dependencies used in CI.";
    case "missing-command":
      return "Update the workflow image or setup steps so the required tool is installed.";
    case "formatter":
      return "Run the formatter/linter locally and commit the resulting changes.";
    case "dependency-resolution":
      return "Pin or adjust dependency versions so the resolver can produce a valid environment.";
    case "local-service":
      return "Ensure the required local service starts successfully before tests run.";
    default:
      return "Align the CI environment with the project’s required tools and dependencies.";
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
