// mcp/call-tool@1 against the fake MCP server: results, tool errors as answers, JSON-RPC errors, and restarts.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeMcp } from "../fake/server";
import contract from "../nodes/v1/mcp/call-tool/call-tool.contract.json";
import execute from "../nodes/v1/mcp/call-tool/call-tool";

const fake = startFakeMcp();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = (path = "/mcp", over: Record<string, unknown> = {}) => ({ stepStarts: 1, connections: { mcp: { url: `${fake.url}${path}`, token: FAKE_TOKEN } }, ...over });

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}

test("calls the tool once and answers its content, text and structuredContent", async () => {
  const out = await execute({ name: "add", arguments: { a: 2, b: 3 } }, ctx());
  expect(out).toEqual({ status: "called", isError: false, text: "5", content: [{ type: "text", text: "5" }], structuredContent: { sum: 5 } });
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  const calls = fake.requests.filter((r) => r.body?.method === "tools/call");
  expect(calls).toHaveLength(1);
  expect(calls[0]!.body.params).toEqual({ name: "add", arguments: { a: 2, b: 3 } });
  expect(calls[0]!.headers.get("mcp-session-id")).toBe("sess-1");
});

test("over text/event-stream too, skipping the server's notifications", async () => {
  expect(await execute({ name: "echo", arguments: { text: "hi" } }, ctx("/sse/mcp"))).toMatchObject({ status: "called", text: "hi", structuredContent: { echoed: "hi" } });
});

test("a tool that fails is an answer: isError true with its content", async () => {
  const out = await execute({ name: "fail" }, ctx());
  expect(out).toEqual({ status: "called", isError: true, text: "boom: the tool failed", content: [{ type: "text", text: "boom: the tool failed" }] });
  expect(fake.requests.find((r) => r.body?.method === "tools/call")!.body.params).toEqual({ name: "fail", arguments: {} });
});

test("a restarted step calls nothing and answers maybe_called", async () => {
  expect(await execute({ name: "add", arguments: { a: 1, b: 1 } }, ctx("/mcp", { stepStarts: 2 }))).toEqual({ status: "maybe_called", isError: false, text: "", content: [] });
  expect(fake.requests).toHaveLength(0);
});

test("repeatable: a restarted step calls the tool again", async () => {
  expect(await execute({ name: "echo", arguments: { text: "again" }, repeatable: true }, ctx("/mcp", { stepStarts: 2 }))).toMatchObject({ status: "called", text: "again" });
});

describe("errors", () => {
  test("an unknown tool (JSON-RPC -32602 Unknown tool): not_found", async () => {
    const e = await failure(execute({ name: "nope" }, ctx()));
    expect(e).toMatchObject({ code: "not_found", message: "tools/call: Unknown tool: nope (JSON-RPC -32602)" });
  });
  test("bad arguments (JSON-RPC -32602): invalid_input", async () => {
    expect((await failure(execute({ name: "add", arguments: { a: "x" } }, ctx()))).code).toBe("invalid_input");
  });
  test("a wrong token: unauthorized", async () => {
    const wrong = { stepStarts: 1, connections: { mcp: { url: `${fake.url}/mcp`, token: "nope" } } };
    expect((await failure(execute({ name: "echo", arguments: { text: "x" } }, wrong))).code).toBe("unauthorized");
  });
  test("no answer to tools/call in time: timeout (the tool may have run), not retried", async () => {
    const e = await failure(execute({ name: "echo", arguments: { text: "x" }, timeoutMs: 300 }, ctx("/slow/mcp")));
    expect(e.code).toBe("timeout");
    expect(e.message).toContain("may have run");
    expect(contract.retryable).not.toContain("timeout");
  });
  test("tools/call's answer lost (a dropped connection): timeout, the tool may have run", async () => {
    fake.script({ path: "/mcp", status: 200, body: { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", serverInfo: { name: "s", version: "1" } } } });
    fake.script({ path: "/mcp", status: 202 }); // notifications/initialized
    fake.script({ path: "/mcp", drop: true }); // tools/call
    const e = await failure(execute({ name: "echo", arguments: { text: "x" } }, ctx("/mcp")));
    expect(e.code).toBe("timeout");
  });
  test("nothing listening: upstream_unavailable (nothing was called)", async () => {
    const down = { stepStarts: 1, connections: { mcp: { url: "http://127.0.0.1:9/mcp" } } };
    expect((await failure(execute({ name: "echo" }, down))).code).toBe("upstream_unavailable");
  });
  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/mcp", status: 503 });
    expect((await failure(execute({ name: "echo" }, ctx()))).code).toBe("upstream_unavailable");
  });
});
