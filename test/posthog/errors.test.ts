import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";
import {
  buildExceptionPayload,
  buildExceptionPayloads,
  classifyExceptionType,
  shipErrorsToPostHogBestEffort,
  type CIErrorEvent,
  type CIErrorContext,
} from "../../src/posthog/errors";

const FAKE_PROJECT_TOKEN = "phc_test_key_456";

const sampleError: CIErrorEvent = {
  message: "TypeError: Cannot read properties of undefined (reading 'map')",
  signature: "sig-typeerror-map-undefined",
  filePaths: ["src/components/List.tsx"],
  context: "at List.render (src/components/List.tsx:42:10)\n    at processChild (node_modules/react-dom/...)",
};

const sampleContext: CIErrorContext = {
  repo: "example-org/example-app",
  runId: "12345678",
  jobName: "test-frontend",
  jobId: 98765,
  branch: "feature/new-list",
  headSha: "abc1234def5678",
  workflowName: "CI Pipeline",
};

describe("PostHog Error Tracking", () => {
  describe("classifyExceptionType", () => {
    it("classifies timeout errors", () => {
      expect(classifyExceptionType("Operation timed out after 30s")).toBe("TimeoutError");
      expect(classifyExceptionType("ETIMEDOUT: connection timeout")).toBe("TimeoutError");
    });

    it("classifies permission errors", () => {
      expect(classifyExceptionType("Permission denied: /var/log")).toBe("PermissionError");
      expect(classifyExceptionType("403 Forbidden")).toBe("PermissionError");
    });

    it("classifies not-found errors", () => {
      expect(classifyExceptionType("ENOENT: no such file or directory")).toBe("NotFoundError");
      expect(classifyExceptionType("Module not found: ./missing")).toBe("NotFoundError");
    });

    it("classifies OOM errors", () => {
      expect(classifyExceptionType("JavaScript heap out of memory")).toBe("OutOfMemoryError");
      expect(classifyExceptionType("Process killed (OOM)")).toBe("OutOfMemoryError");
    });

    it("classifies syntax errors", () => {
      expect(classifyExceptionType("SyntaxError: Unexpected token '{'")).toBe("SyntaxError");
      expect(classifyExceptionType("Parse error in config.yml")).toBe("SyntaxError");
    });

    it("classifies type errors", () => {
      expect(classifyExceptionType("TypeError: undefined is not a function")).toBe("TypeError");
    });

    it("classifies network errors", () => {
      expect(classifyExceptionType("ECONNREFUSED: connection refused")).toBe("NetworkError");
      expect(classifyExceptionType("network socket disconnected")).toBe("NetworkError");
    });

    it("classifies rate limit errors", () => {
      expect(classifyExceptionType("429 Too Many Requests")).toBe("RateLimitError");
      expect(classifyExceptionType("Rate limit exceeded")).toBe("RateLimitError");
    });

    it("classifies segfaults", () => {
      expect(classifyExceptionType("Segmentation fault (core dumped)")).toBe("SegmentationFault");
    });

    it("classifies assertion errors", () => {
      expect(classifyExceptionType("AssertionError: expected 1 to equal 2")).toBe("AssertionError");
    });

    it("defaults to CIError for unrecognized messages", () => {
      expect(classifyExceptionType("Something went wrong")).toBe("CIError");
      expect(classifyExceptionType("Exit code 1")).toBe("CIError");
    });
  });

  describe("buildExceptionPayload", () => {
    it("uses the EU capture endpoint by default", () => {
      const { url } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      expect(url).toBe("https://eu.i.posthog.com/capture/");
    });

    it("allows overriding the capture URL", () => {
      const { url } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN, {
        captureUrl: "https://custom.posthog.example/capture/",
      });
      expect(url).toBe("https://custom.posthog.example/capture/");
    });

    it("uses $exception as the event name", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.event).toBe("$exception");
    });

    it("includes the project token", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.api_key).toBe(FAKE_PROJECT_TOKEN);
    });

    it("uses ci-scout-{repo} as distinct_id", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.distinct_id).toBe("ci-scout-example-org/example-app");
    });

    it("sets $exception_message from the error message", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.properties.$exception_message).toBe(
        "TypeError: Cannot read properties of undefined (reading 'map')"
      );
    });

    it("classifies the $exception_type from the message", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.properties.$exception_type).toBe("TypeError");
    });

    it("uses error context as $exception_stack_trace_raw", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.properties.$exception_stack_trace_raw).toContain("List.render");
      expect(parsed.properties.$exception_stack_trace_raw).toContain("src/components/List.tsx:42:10");
    });

    it("falls back to the error message when context is empty", () => {
      const errorNoContext: CIErrorEvent = {
        ...sampleError,
        context: "",
      };
      const { body } = buildExceptionPayload(errorNoContext, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.properties.$exception_stack_trace_raw).toBe(sampleError.message);
    });

    it("uses error signature as $exception_fingerprint", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.properties.$exception_fingerprint).toEqual(["sig-typeerror-map-undefined"]);
    });

    it("includes PostHog groups for repo and CI job", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      expect(parsed.properties.$groups).toEqual({
        repo: "example-org/example-app",
        ci_job: "test-frontend",
      });
    });

    it("includes all CI metadata properties", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      const props = parsed.properties;

      expect(props.ci_repo).toBe("example-org/example-app");
      expect(props.ci_run_id).toBe("12345678");
      expect(props.ci_job_name).toBe("test-frontend");
      expect(props.ci_job_id).toBe("98765");
      expect(props.ci_branch).toBe("feature/new-list");
      expect(props.ci_head_sha).toBe("abc1234def5678");
      expect(props.ci_workflow).toBe("CI Pipeline");
    });

    it("includes error details properties", () => {
      const { body } = buildExceptionPayload(sampleError, sampleContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      const props = parsed.properties;

      expect(props.error_signature).toBe("sig-typeerror-map-undefined");
      expect(props.error_file_paths).toEqual(["src/components/List.tsx"]);
      expect(props.source).toBe("ci-culprit-scout");
      expect(props.error_selection_source).toBe("extraction");
      expect(props.error_selection_reason).toBeNull();
    });

    it("records agent-picked error metadata when provided", () => {
      const { body } = buildExceptionPayload(
        {
          ...sampleError,
          selectionSource: "agent",
          selectionReason: "Chosen by the agent as the earliest causal application error.",
        },
        sampleContext,
        FAKE_PROJECT_TOKEN
      );
      const parsed = JSON.parse(body);
      const props = parsed.properties;

      expect(props.error_selection_source).toBe("agent");
      expect(props.error_selection_reason).toContain("earliest causal application error");
    });

    it("handles optional CI context fields as null", () => {
      const minimalContext: CIErrorContext = {
        repo: "org/repo",
        runId: "999",
        jobName: "build",
      };
      const { body } = buildExceptionPayload(sampleError, minimalContext, FAKE_PROJECT_TOKEN);
      const parsed = JSON.parse(body);
      const props = parsed.properties;

      expect(props.ci_job_id).toBeNull();
      expect(props.ci_branch).toBeNull();
      expect(props.ci_head_sha).toBeNull();
      expect(props.ci_workflow).toBeNull();
    });
  });

  describe("buildExceptionPayloads", () => {
    it("returns one payload per error", () => {
      const errors: CIErrorEvent[] = [
        sampleError,
        {
          message: "ENOENT: no such file or directory, open '/tmp/cache'",
          signature: "sig-enoent-cache",
          filePaths: [],
          context: "",
        },
      ];
      const payloads = buildExceptionPayloads(errors, sampleContext, FAKE_PROJECT_TOKEN);
      expect(payloads).toHaveLength(2);

      const first = JSON.parse(payloads[0]!.body);
      const second = JSON.parse(payloads[1]!.body);
      expect(first.properties.$exception_type).toBe("TypeError");
      expect(second.properties.$exception_type).toBe("NotFoundError");
    });

    it("returns empty array for no errors", () => {
      const payloads = buildExceptionPayloads([], sampleContext, FAKE_PROJECT_TOKEN);
      expect(payloads).toHaveLength(0);
    });
  });

  describe("shipErrorsToPostHogBestEffort", () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(() => {
      originalFetch = globalThis.fetch;
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it("does nothing for empty errors array", () => {
      const fetchMock = mock(() => Promise.resolve(new Response("ok", { status: 200 })));
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      shipErrorsToPostHogBestEffort([], sampleContext, FAKE_PROJECT_TOKEN);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fires fetch for each error without awaiting", () => {
      const fetchMock = mock(() => Promise.resolve(new Response("ok", { status: 200 })));
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const errors: CIErrorEvent[] = [
        sampleError,
        {
          message: "ENOENT: no such file",
          signature: "sig-enoent",
          filePaths: [],
          context: "",
        },
      ];

      shipErrorsToPostHogBestEffort(errors, sampleContext, FAKE_PROJECT_TOKEN);

      // Fire-and-forget: fetch was called but we don't await it
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("silently swallows fetch failures", () => {
      const fetchMock = mock(() => Promise.reject(new Error("network down")));
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      // Should not throw
      expect(() => {
        shipErrorsToPostHogBestEffort([sampleError], sampleContext, FAKE_PROJECT_TOKEN);
      }).not.toThrow();
    });
  });
});
