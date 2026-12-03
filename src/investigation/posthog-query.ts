/**
 * Direct PostHog MCP query via HTTP — fallback when MCP tools don't load.
 *
 * Environment:
 *   POSTHOG_API_KEY — personal API key. Bun loads it automatically from `.env` if present.
 */

const POSTHOG_MCP_URL = "https://mcp.posthog.com/mcp";
const POSTHOG_EU_QUERY_URL = "https://eu.i.posthog.com/api/projects";

interface McpRequest {
  tool: string;
  args: Record<string, unknown>;
}

interface McpJsonRpcResponse {
  jsonrpc: "2.0";
  id: number;
  result?: unknown;
  error?: { code: number; message: string };
}

function requireApiKey(): string {
  const apiKey = process.env.POSTHOG_API_KEY;
  if (!apiKey) {
    throw new Error(
      "POSTHOG_API_KEY is required. Set it in your environment or in a local .env file."
    );
  }
  return apiKey;
}

function getProjectId(): string {
  const projectId = process.env.POSTHOG_PROJECT_ID;
  if (!projectId) {
    throw new Error(
      "POSTHOG_PROJECT_ID is required for the direct query API fallback."
    );
  }

  return projectId;
}

async function mcpCall(
  method: string,
  params: Record<string, unknown>,
  id: number,
  sessionId?: string
): Promise<{ result: McpJsonRpcResponse; sessionId: string }> {
  const apiKey = requireApiKey();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${apiKey}`,
  };
  if (sessionId) {
    headers["Mcp-Session-Id"] = sessionId;
  }

  const response = await fetch(POSTHOG_MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`HTTP ${response.status}: ${body}`);
  }

  const newSessionId =
    response.headers.get("mcp-session-id") || sessionId || "";

  // Parse SSE response
  const text = await response.text();
  const lines = text.split("\n");
  for (const line of lines) {
    if (line.startsWith("data: ")) {
      const parsed = JSON.parse(line.slice(6)) as McpJsonRpcResponse;
      return { result: parsed, sessionId: newSessionId };
    }
  }

  // Try parsing as direct JSON
  const parsed = JSON.parse(text) as McpJsonRpcResponse;
  return { result: parsed, sessionId: newSessionId };
}

export async function callPostHogTool(request: McpRequest): Promise<unknown> {
  const apiKey = requireApiKey();

  if (!request.tool) {
    throw new Error("Missing 'tool' in request");
  }

  try {
    // Step 1: Initialize MCP session
    const init = await mcpCall(
      "initialize",
      {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "posthog-query-script", version: "1.0.0" },
      },
      1
    );

    const sessionId = init.sessionId;

    // Step 2: Send initialized notification
    const notifHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${apiKey}`,
      "Mcp-Session-Id": sessionId,
    };

    await fetch(POSTHOG_MCP_URL, {
      method: "POST",
      headers: notifHeaders,
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }),
    });

    // Step 3: Call the requested tool
    const toolResult = await mcpCall(
      "tools/call",
      {
        name: request.tool,
        arguments: request.args,
      },
      2,
      sessionId
    );

    if (toolResult.result.error) {
      throw new Error(toolResult.result.error.message);
    }

    const payload = toolResult.result.result;
    if (request.tool === "query-run" && isErrorResult(payload)) {
      return await callQueryApi(apiKey, request.args);
    }

    return payload;
  } catch (error) {
    if (request.tool === "query-run") {
      return await callQueryApi(apiKey, request.args);
    }
    throw error;
  }
}

async function callQueryApi(apiKey: string, args: Record<string, unknown>): Promise<unknown> {
  const projectId = getProjectId();
  const response = await fetch(`${POSTHOG_EU_QUERY_URL}/${projectId}/query/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`HTTP ${response.status}: ${body}`);
  }

  return await response.json();
}

function isErrorResult(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  const isError = (result as { isError?: unknown }).isError;
  if (isError === true) return true;

  const content = (result as { content?: Array<{ text?: string }> }).content;
  if (!Array.isArray(content)) return false;

  return content.some((entry) => typeof entry?.text === "string" && entry.text.includes("MCP error"));
}
