import { describe, it, expect } from "bun:test";
import {
  buildCapturePayload,
  buildCurlCommand,
  type TriageEvent,
} from "../../src/posthog/recorder";

const FAKE_PROJECT_TOKEN = "phc_test_key_123";

const sampleEvent: TriageEvent = {
  repo: "example-org/example-app",
  runId: "12345678",
  jobName: "test-backend",
  classification: "infra",
  confidence: "high",
  headSha: "deadbeef1234",
  branch: "main",
  workflowName: "Example CI",
  provider: "github-actions",
  infraCategory: "docker-rate-limit",
  culpritSha: "abc1234",
  culpritAuthor: "alice",
  errorSignatures: ["sig-abc", "sig-def"],
  durationMs: 4200,
  failedStepCount: 2,
  suspectCount: 1,
  matchedCategories: ["docker-rate-limit", "network"],
  suggestedAction: "Retry the job after authenticating to Docker Hub.",
  triageVersion: "v2",
  signalCount: 5,
  unmatchedCount: 1,
  fixSuggestion: "Add Docker Hub credentials to CI secrets.",
  htmlUrl: "https://github.com/example-org/example-app/actions/runs/12345678",
  totalJobCount: 5,
  failedJobCount: 2,
  errorCount: 3,
  investigationDurationMs: 8500,
  logSource: "github",
  primaryErrorMessage: "TypeError: undefined is not a function",
  primaryErrorSignature: "sig-typeerror-primary",
  primaryErrorCategory: "runtime",
  primaryErrorReason: "Earliest application-level failure after the suspect refactor.",
};

describe("PostHog Recorder", () => {
  describe("buildCapturePayload", () => {
    it("returns the EU PostHog capture URL", () => {
      const { url } = buildCapturePayload(sampleEvent, FAKE_PROJECT_TOKEN);
      expect(url).toBe("https://eu.i.posthog.com/capture/");
    });

    it("allows overriding the capture URL", () => {
      const { url } = buildCapturePayload(sampleEvent, FAKE_PROJECT_TOKEN, {
        captureUrl: "https://app.posthog.example/capture/",
      });
      expect(url).toBe("https://app.posthog.example/capture/");
    });

    it("has the correct event name", () => {
      const { body } = buildCapturePayload(sampleEvent, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.event).toBe("ci-failure-analysis");
    });

    it("includes all triage fields as properties", () => {
      const { body } = buildCapturePayload(sampleEvent, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      const props = parsed.properties;

      expect(props.repo).toBe("example-org/example-app");
      expect(props.run_id).toBe("12345678");
      expect(props.job_name).toBe("test-backend");
      expect(props.classification).toBe("infra");
      expect(props.confidence).toBe("high");
      expect(props.head_sha).toBe("deadbeef1234");
      expect(props.branch).toBe("main");
      expect(props.workflow_name).toBe("Example CI");
      expect(props.provider).toBe("github-actions");
      expect(props.infra_category).toBe("docker-rate-limit");
      expect(props.culprit_sha).toBe("abc1234");
      expect(props.culprit_author).toBe("alice");
      expect(props.error_signatures).toEqual(["sig-abc", "sig-def"]);
      expect(props.duration_ms).toBe(4200);
      expect(props.failed_step_count).toBe(2);
      expect(props.suspect_count).toBe(1);
      expect(props.matched_categories).toEqual(["docker-rate-limit", "network"]);
      expect(props.suggested_action).toBe("Retry the job after authenticating to Docker Hub.");
      expect(props.triage_version).toBe("v2");
      expect(props.signal_count).toBe(5);
      expect(props.unmatched_count).toBe(1);
      expect(props.fix_suggestion).toBe("Add Docker Hub credentials to CI secrets.");
      expect(props.html_url).toBe("https://github.com/example-org/example-app/actions/runs/12345678");
      expect(props.total_job_count).toBe(5);
      expect(props.failed_job_count).toBe(2);
      expect(props.error_count).toBe(3);
      expect(props.investigation_duration_ms).toBe(8500);
      expect(props.log_source).toBe("github");
      expect(props.primary_error_message).toBe("TypeError: undefined is not a function");
      expect(props.primary_error_signature).toBe("sig-typeerror-primary");
      expect(props.primary_error_category).toBe("runtime");
      expect(props.primary_error_reason).toContain("Earliest application-level failure");
    });

    it("includes PostHog groups for repo and CI job", () => {
      const { body } = buildCapturePayload(sampleEvent, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);

      expect(parsed.properties.$groups).toEqual({
        repo: "example-org/example-app",
        ci_job: "test-backend",
      });
    });

    it("uses ci-scout-{repo} as distinct_id", () => {
      const { body } = buildCapturePayload(sampleEvent, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.distinct_id).toBe("ci-scout-example-org/example-app");
    });

    it("includes the project token in the payload", () => {
      const { body } = buildCapturePayload(sampleEvent, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.api_key).toBe(FAKE_PROJECT_TOKEN);
    });

    it("sets optional fields to null when omitted", () => {
      const minimalEvent: TriageEvent = {
        repo: "org/repo",
        runId: "999",
        jobName: "build",
        classification: "code-break",
        confidence: "low",
        errorSignatures: [],
        durationMs: 100,
      };
      const { body } = buildCapturePayload(minimalEvent, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);

      expect(parsed.properties.infra_category).toBeNull();
      expect(parsed.properties.culprit_sha).toBeNull();
      expect(parsed.properties.culprit_author).toBeNull();
      expect(parsed.properties.branch).toBeNull();
      expect(parsed.properties.head_sha).toBeNull();
      expect(parsed.properties.workflow_name).toBeNull();
      expect(parsed.properties.provider).toBeNull();
      expect(parsed.properties.failed_step_count).toBeNull();
      expect(parsed.properties.suspect_count).toBeNull();
      expect(parsed.properties.matched_categories).toEqual([]);
      expect(parsed.properties.suggested_action).toBeNull();
      expect(parsed.properties.triage_version).toBe("v1");
      expect(parsed.properties.signal_count).toBeNull();
      expect(parsed.properties.unmatched_count).toBeNull();
      expect(parsed.properties.fix_suggestion).toBeNull();
      expect(parsed.properties.html_url).toBeNull();
      expect(parsed.properties.total_job_count).toBeNull();
      expect(parsed.properties.failed_job_count).toBeNull();
      expect(parsed.properties.error_count).toBeNull();
      expect(parsed.properties.investigation_duration_ms).toBeNull();
      expect(parsed.properties.log_source).toBeNull();
      expect(parsed.properties.primary_error_message).toBeNull();
      expect(parsed.properties.primary_error_signature).toBeNull();
      expect(parsed.properties.primary_error_category).toBeNull();
      expect(parsed.properties.primary_error_reason).toBeNull();
    });

    it("includes signal and fix metadata when provided", () => {
      const eventWithMeta: TriageEvent = {
        ...sampleEvent,
        signalCount: 12,
        unmatchedCount: 3,
        fixSuggestion: "Upgrade Node to v20 LTS.",
      };
      const { body } = buildCapturePayload(eventWithMeta, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);

      expect(parsed.properties.signal_count).toBe(12);
      expect(parsed.properties.unmatched_count).toBe(3);
      expect(parsed.properties.fix_suggestion).toBe("Upgrade Node to v20 LTS.");
    });

    it("includes enrichment metadata when provided", () => {
      const enrichedEvent: TriageEvent = {
        ...sampleEvent,
        htmlUrl: "https://github.com/example-org/example-app/actions/runs/99999",
        totalJobCount: 10,
        failedJobCount: 3,
        errorCount: 7,
        investigationDurationMs: 12000,
        logSource: "posthog",
      };
      const { body } = buildCapturePayload(enrichedEvent, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);

      expect(parsed.properties.html_url).toBe("https://github.com/example-org/example-app/actions/runs/99999");
      expect(parsed.properties.total_job_count).toBe(10);
      expect(parsed.properties.failed_job_count).toBe(3);
      expect(parsed.properties.error_count).toBe(7);
      expect(parsed.properties.investigation_duration_ms).toBe(12000);
      expect(parsed.properties.log_source).toBe("posthog");
    });

    it("sets enrichment metadata to null when omitted", () => {
      const { htmlUrl, totalJobCount, failedJobCount, errorCount, investigationDurationMs, logSource, ...eventWithoutEnrichment } = sampleEvent;
      const bareEvent: TriageEvent = eventWithoutEnrichment;
      const { body } = buildCapturePayload(bareEvent, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);

      expect(parsed.properties.html_url).toBeNull();
      expect(parsed.properties.total_job_count).toBeNull();
      expect(parsed.properties.failed_job_count).toBeNull();
      expect(parsed.properties.error_count).toBeNull();
      expect(parsed.properties.investigation_duration_ms).toBeNull();
      expect(parsed.properties.log_source).toBeNull();
    });

    it("sets signal and fix metadata to null when omitted", () => {
      const { signalCount, unmatchedCount, fixSuggestion, ...eventWithoutMeta } = sampleEvent;
      const bareEvent: TriageEvent = eventWithoutMeta;
      const { body } = buildCapturePayload(bareEvent, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);

      expect(parsed.properties.signal_count).toBeNull();
      expect(parsed.properties.unmatched_count).toBeNull();
      expect(parsed.properties.fix_suggestion).toBeNull();
    });

    it("preserves the classification field in properties", () => {
      const variants: TriageEvent["classification"][] = [
        "infra",
        "intermittent",
        "code-break",
        "environment",
      ];
      for (const cls of variants) {
        const ev = { ...sampleEvent, classification: cls };
        const { body } = buildCapturePayload(ev, FAKE_PROJECT_TOKEN);
        const parsed = JSON.parse(body);
        expect(parsed.properties.classification).toBe(cls);
      }
    });
  });

  describe("buildCurlCommand", () => {
    it("returns a valid curl command string", () => {
      const cmd = buildCurlCommand(sampleEvent);
      expect(cmd).toContain("curl -sS --fail-with-body -X POST");
      expect(cmd).toContain("-X POST");
      expect(cmd).toContain("https://eu.i.posthog.com/capture/");
    });

    it("includes the Content-Type header", () => {
      const cmd = buildCurlCommand(sampleEvent);
      expect(cmd).toContain("Content-Type: application/json");
    });

    it("expects the project token from an environment variable instead of embedding it", () => {
      const cmd = buildCurlCommand(sampleEvent);
      expect(cmd).toContain('POSTHOG_PROJECT_TOKEN="${POSTHOG_PROJECT_TOKEN:?POSTHOG_PROJECT_TOKEN is required}"');
      expect(cmd).not.toContain(FAKE_PROJECT_TOKEN);
    });

    it("includes the -d flag with JSON body", () => {
      const cmd = buildCurlCommand(sampleEvent);
      expect(cmd).toContain("--data-binary @-");
      expect(cmd).toContain("ci-failure-analysis");
    });

    it("fails on non-2xx responses instead of succeeding silently", () => {
      const cmd = buildCurlCommand(sampleEvent);
      expect(cmd).toContain("-sS");
      expect(cmd).toContain("--fail-with-body");
    });
  });
});
