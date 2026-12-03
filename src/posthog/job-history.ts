export interface CIJobHistoryEntry {
  conclusion: "success" | "failure" | "skipped" | string;
  timestamp: string;
  sha?: string;
  runId?: string;
  workflowName?: string;
  branch?: string;
  startedAt?: string;
  completedAt?: string;
  actor?: string;
}

export interface JobHistorySignal {
  sampleSize: number;
  successes: number;
  failures: number;
  skipped: number;
  failureRatePct: number;
  mixedHistory: boolean;
  distinctShas: number;
  recentConclusions: string[];
  currentStreak: {
    type: "success" | "failure" | "skipped" | "none";
    length: number;
  };
  likelyIntermittent: boolean;
}

export function analyzeJobHistory(entries: CIJobHistoryEntry[]): JobHistorySignal {
  const sorted = [...entries].sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
  );

  const recentConclusions = sorted.map((entry) => entry.conclusion);
  const successes = sorted.filter((entry) => entry.conclusion === "success").length;
  const failures = sorted.filter((entry) => entry.conclusion === "failure").length;
  const skipped = sorted.filter((entry) => entry.conclusion === "skipped").length;
  const sampleSize = sorted.length;
  const evaluatedRuns = successes + failures;
  const failureRatePct = evaluatedRuns === 0
    ? 0
    : roundOneDecimal((failures / evaluatedRuns) * 100);
  const mixedHistory = successes > 0 && failures > 0;
  const distinctShas = new Set(
    sorted.map((entry) => entry.sha).filter((sha): sha is string => Boolean(sha))
  ).size;

  const currentStreak = calculateCurrentStreak(recentConclusions);
  const likelyIntermittent =
    failures >= 2 &&
    successes >= 1 &&
    mixedHistory &&
    distinctShas >= 2 &&
    failureRatePct >= 15 &&
    failureRatePct <= 60;

  return {
    sampleSize,
    successes,
    failures,
    skipped,
    failureRatePct,
    mixedHistory,
    distinctShas,
    recentConclusions,
    currentStreak,
    likelyIntermittent,
  };
}

function calculateCurrentStreak(
  recentConclusions: string[]
): JobHistorySignal["currentStreak"] {
  const first = recentConclusions[0];
  if (!first) {
    return { type: "none", length: 0 };
  }

  let length = 0;
  for (const conclusion of recentConclusions) {
    if (conclusion !== first) break;
    length++;
  }

  if (first === "success" || first === "failure" || first === "skipped") {
    return { type: first, length };
  }

  return { type: "none", length: 0 };
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}
