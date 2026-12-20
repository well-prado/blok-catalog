// mcp/list-tools@1 against the fake MCP server: the handshake, both reply formats, pagination and each error.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, PROTOCOL, startFakeMcp } from "../fake/server";
import contract from "../nodes/v1/mcp/list-tools/list-tools.contract.json";
import execute from "../nodes/v1/mcp/list-tools/list-tools";

const fake = startFakeMcp();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = (path = "/mcp", token = FAKE_TOKEN) => ({ connections: { mcp: { url: `${fake.url}${path}`, token } } });

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}

const NAMES = ["echo", "add", "fail"];

test("initialize, initialized, every tools/list page, then DELETE of the session", async () => {
  const out = await execute({}, ctx());
  expect(out.tools.map((t) => t.name)).toEqual(NAMES);
  expect(out.tools[0]).toEqual({ name: "echo", description: "Echoes the text", inputSchema: expect.any(Object), annotations: { readOnlyHint: true } });
  expect(out.tools[1]).toMatchObject({ title: "Add", outputSchema: expect.any(Object) });
  expect(out).toMatchObject({ server: { name: "fake-mcp", version: "1.2.3" }, protocolVersion: PROTOCOL });
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);

  const [init, initialized, page1, page2, del] = fake.requests;
  expect(init!.body).toMatchObject({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: expect.any(String) } } });
  expect(init!.headers.get("accept")).toBe("application/json, text/event-stream");
  expect(init!.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  expect(init!.headers.get("mcp-session-id")).toBeNull();
  expect(initialized!.body).toEqual({ jsonrpc: "2.0", method: "notifications/initialized" });
  expect(initialized!.headers.get("mcp-session-id")).toBe("sess-1");
  expect(page1!.body).toMatchObject({ method: "tools/list", params: {} });
  expect(page2!.body).toMatchObject({ method: "tools/list", params: { cursor: "page-2" } });
  expect(page2!.headers.get("mcp-protocol-version")).toBe(PROTOCOL);
  expect(del!.method).toBe("DELETE");
  expect(fake.requests).toHaveLength(5);
});

test("a server that answers text/event-stream: the event with the request's id is the answer", async () => {
  expect((await execute({}, ctx("/sse/mcp"))).tools.map((t) => t.name)).toEqual(NAMES);
});

test("a server without sessions: no Mcp-Session-Id, no DELETE", async () => {
  expect((await execute({}, ctx("/stateless/mcp"))).tools).toHaveLength(3);
  expect(fake.requests.some((r) => r.method === "DELETE")).toBe(false);
  expect(fake.requests.every((r) => r.headers.get("mcp-session-id") === null)).toBe(true);
});

describe("errors", () => {
  test("a wrong token: unauthorized", async () => {
    expect((await failure(execute({}, ctx("/mcp", "nope")))).code).toBe("unauthorized");
  });
  test("no token where one is needed: unauthorized", async () => {
    expect((await failure(execute({}, { connections: { mcp: { url: `${fake.url}/mcp` } } }))).code).toBe("unauthorized");
  });
  test("a wrong url: not_found", async () => {
    expect((await failure(execute({}, ctx("/nope")))).code).toBe("not_found");
  });
  test("403: forbidden", async () => {
    fake.script({ path: "/mcp", status: 403, body: { error: "forbidden" } });
    expect((await failure(execute({}, ctx()))).code).toBe("forbidden");
  });
  test("429: rate_limited", async () => {
    fake.script({ path: "/mcp", status: 429 });
    expect((await failure(execute({}, ctx()))).code).toBe("rate_limited");
  });
  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/mcp", status: 502 });
    expect((await failure(execute({}, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a JSON-RPC error from the server's own rule: provider_rejected", async () => {
    fake.script({ path: "/mcp", body: { jsonrpc: "2.0", id: 1, error: { code: -32000, message: "server is read-only today" } } });
    const e = await failure(execute({}, ctx()));
    expect(e).toMatchObject({ code: "provider_rejected", message: "initialize: server is read-only today (JSON-RPC -32000)" });
  });
  test("a JSON-RPC invalid request: invalid_input; method not found: not_found", async () => {
    fake.script({ path: "/mcp", body: { jsonrpc: "2.0", id: 1, error: { code: -32600, message: "Invalid Request" } } });
    expect((await failure(execute({}, ctx()))).code).toBe("invalid_input");
    fake.script({ path: "/mcp", body: { jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found" } } });
    expect((await failure(execute({}, ctx()))).code).toBe("not_found");
  });
  test("an answer without the request's id: upstream_unavailable", async () => {
    fake.script({ path: "/mcp", body: { jsonrpc: "2.0", id: 99, result: {} } });
    expect((await failure(execute({}, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/mcp", drop: true });
    expect((await failure(execute({}, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable", async () => {
    const e = await failure(execute({}, { connections: { mcp: { url: "http://127.0.0.1:9/mcp" } } }));
    expect(e.code).toBe("upstream_unavailable");
  });
  test("no url in the connection: a configuration error", async () => {
    const e: any = await execute({}, { connections: { mcp: {} } }).catch((e) => e);
    expect(e.code).toBeUndefined();
  });
});
