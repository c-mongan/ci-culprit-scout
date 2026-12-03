// CI Culprit Scout — Public API
// Data extractors (scripts collect, LLM reasons)
export { extractLogStructure, analyzeMultiJobRun, type LogStructure, type CIStep, type ErrorContext, type MultiJobTriageInput, type MultiJobTriageResult } from "./extractors/log-structure";
export { extractInfraSignals, type InfraSignals, type InfraMatch, type UnmatchedError } from "./extractors/infra-signals";
export { extractCommitSignals, analyzeDiffRelevance, type CommitSignalData, type CommitInput, type ErrorInput, type DiffAwareSignal } from "./extractors/commit-signals";
export { analyzeRetrySignal, type RetrySignal } from "./extractors/retry-signals";

// Pattern library (signals, not verdicts)
export { classifyInfra, INFRA_PATTERNS, type InfraResult, type InfraPattern } from "./classifiers/infra";
export { classifyEnvironment, buildAutoTriageDecision, type AutoTriageDecision, type AutoTriageDecisionInput, type EnvironmentMatch } from "./classifiers/auto-triage";

// Utilities
export { parseErrors, extractErrorContext, type ParsedError } from "./utils/log-parser";
export { normalizeError, createErrorSignature, matchErrorSignatures, type ErrorHistoryMatch } from "./utils/error-signature";
export { normalizeCommitExtractorInput, type CommitExtractorInput } from "./utils/commit-extractor-input";
export { createUnifiedDiff, type UnifiedDiff } from "./utils/unified-diff";

// Report formatting
export { formatReport, type TriageReport } from "./report/formatter";

// PostHog integration
export { buildCapturePayload, buildCurlCommand, sendCapturePayload, type TriageEvent } from "./posthog/recorder";
export { buildLogsPayload, buildLogsCurlCommand, sendLogsPayload, type CIJobLogEvent, type PostHogLogsOptions } from "./posthog/logs";
export { buildExceptionPayload, buildExceptionPayloads, sendExceptionPayload, shipErrorsToPostHogBestEffort, classifyExceptionType, type CIErrorEvent, type CIErrorContext, type PostHogErrorsOptions } from "./posthog/errors";
export { analyzeJobHistory, type CIJobHistoryEntry, type JobHistorySignal } from "./posthog/job-history";
