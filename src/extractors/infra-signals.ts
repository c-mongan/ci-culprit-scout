import { classifyInfra, INFRA_PATTERNS } from "../classifiers/infra";
import { createErrorSignature } from "../utils/error-signature";

export interface InfraMatch {
  error: string;
  category: string;
  confidence: number;
  matchedPattern: string;
  signature: string;
}

export interface UnmatchedError {
  error: string;
  signature: string;
}

export interface InfraSignals {
  patternsChecked: number;
  categoriesChecked: string[];
  matches: InfraMatch[];
  unmatched: UnmatchedError[];
}

export function extractInfraSignals(errors: string[]): InfraSignals {
  const categoriesChecked = [...new Set(INFRA_PATTERNS.map((p) => p.category))];
  const matches: InfraMatch[] = [];
  const unmatched: UnmatchedError[] = [];

  for (const error of errors) {
    const result = classifyInfra(error);
    const signature = createErrorSignature(error);

    if (result) {
      matches.push({
        error,
        category: result.category,
        confidence: result.confidence,
        matchedPattern: result.matchedPattern,
        signature,
      });
    } else {
      unmatched.push({
        error,
        signature,
      });
    }
  }

  return {
    patternsChecked: INFRA_PATTERNS.length,
    categoriesChecked,
    matches,
    unmatched,
  };
}
