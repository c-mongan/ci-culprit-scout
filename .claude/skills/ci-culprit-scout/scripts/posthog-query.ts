#!/usr/bin/env bun
export { callPostHogTool } from "../../../../src/investigation/posthog-query";

if (import.meta.main) {
  const input = await Bun.stdin.text();
  const request = JSON.parse(input.trim());
  const { callPostHogTool } = await import("../../../../src/investigation/posthog-query");
  const result = await callPostHogTool(request);
  console.log(JSON.stringify(result, null, 2));
}
