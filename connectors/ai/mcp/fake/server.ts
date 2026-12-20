// A fake MCP server over Streamable HTTP on the shared fake-http kit. Run alone: bun fake/server.ts
// Paths pick the transport's flavour: /mcp answers application/json with a session (Mcp-Session-Id), /sse/mcp answers
// text/event-stream (a progress notification first, then the answer) with a session, /stateless/mcp keeps no session,
// /slow/mcp answers tools/call after 1.5 s. A session must send notifications/initialized before tools/*; DELETE ends
// it. Tools: echo {text} (text and structuredContent), add {a, b}, fail (isError true); tools/list answers two pages.
// An unknown tool is JSON-RPC -32602 "Unknown tool", an unknown method -32601.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-mcp-token";
export const PROTOCOL = "2025-06-18";

const TOOLS = [
  { name: "echo", description: "Echoes the text", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }, annotations: { readOnlyHint: true } },
  { name: "add", title: "Add", description: "Adds two numbers", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] }, outputSchema: { type: "object", properties: { sum: { type: "number" } } } },
  { name: "fail", description: "Always fails", inputSchema: { type: "object" } },
];

function call(name: string, args: any) {
  if (name === "echo") return { content: [{ type: "text", text: String(args?.text ?? "") }], structuredContent: { echoed: args?.text } };
  if (name === "add") return { content: [{ type: "text", text: String(args.a + args.b) }], structuredContent: { sum: args.a + args.b } };
  return { content: [{ type: "text", text: "boom: the tool failed" }], isError: true };
}

export function startFakeMcp() {
  let nextSession = 1;
  const sessions = new Map<string, { initialized: boolean }>();
  return startFakeHttp(async (req: Recorded) => {
    const flavour = req.path.split("/")[1] === "mcp" ? "json" : req.path.split("/")[1];
    if (!["json", "sse", "stateless", "slow"].includes(flavour!) || !req.path.endsWith("/mcp")) return new Response("Not Found", { status: 404 });
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`)
      return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } }, { status: 401, headers: { "www-authenticate": 'Bearer realm="fake"' } });
    const sid = req.headers.get("mcp-session-id");
    if (req.method === "DELETE") return new Response(null, { status: sid && sessions.delete(sid) ? 200 : 404 });
    if (req.method !== "POST") return new Response(null, { status: 405 });
    if (!(req.headers.get("accept") ?? "").includes("text/event-stream") || !(req.headers.get("accept") ?? "").includes("application/json"))
      return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Not Acceptable: Client must accept both application/json and text/event-stream" } }, { status: 406 });
    const msg = req.body ?? {};
    const stateful = flavour !== "stateless";
    const reply = (body: object, headers: Record<string, string> = {}) => {
      if (flavour !== "sse") return Response.json(body, { headers });
      const progress = { jsonrpc: "2.0", method: "notifications/message", params: { level: "info", data: "working" } };
      return new Response(`event: message\ndata: ${JSON.stringify(progress)}\n\nevent: message\nid: 1\ndata: ${JSON.stringify(body)}\n\n`, {
        headers: { "content-type": "text/event-stream", ...headers },
      });
    };
    const ok = (result: object, headers?: Record<string, string>) => reply({ jsonrpc: "2.0", id: msg.id, result }, headers);
    const rpcError = (code: number, message: string) => reply({ jsonrpc: "2.0", id: msg.id, error: { code, message } });

    if (msg.method === "initialize") {
      const headers: Record<string, string> = {};
      if (stateful) {
        const id = `sess-${nextSession++}`;
        sessions.set(id, { initialized: false });
        headers["mcp-session-id"] = id;
      }
      return ok({ protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "fake-mcp", version: "1.2.3" } }, headers);
    }
    const session = sid ? sessions.get(sid) : undefined;
    if (stateful && !session) return new Response(sid ? "Session not found" : "Bad Request: No valid session ID provided", { status: sid ? 404 : 400 });
    if (req.headers.get("mcp-protocol-version") !== PROTOCOL) return new Response("Bad Request: Unsupported protocol version", { status: 400 });
    if (msg.method === "notifications/initialized") {
      if (session) session.initialized = true;
      return new Response(null, { status: 202 });
    }
    if (session && !session.initialized) return rpcError(-32600, "Session not initialized");
    if (msg.method === "tools/list")
      return msg.params?.cursor === "page-2" ? ok({ tools: TOOLS.slice(2) }) : ok({ tools: TOOLS.slice(0, 2), nextCursor: "page-2" });
    if (msg.method === "tools/call") {
      const name = msg.params?.name;
      if (!TOOLS.some((t) => t.name === name)) return rpcError(-32602, `Unknown tool: ${name}`);
      if (name === "add" && (typeof msg.params.arguments?.a !== "number" || typeof msg.params.arguments?.b !== "number"))
        return rpcError(-32602, "Invalid arguments for tool add: a and b must be numbers");
      if (flavour === "slow") await Bun.sleep(1500);
      return ok(call(name, msg.params.arguments));
    }
    return rpcError(-32601, `Method not found: ${msg.method}`);
  });
}

if (import.meta.main) {
  const fake = startFakeMcp();
  console.log(`fake MCP server on ${fake.url}/mcp (also /sse/mcp, /stateless/mcp)  (token: ${FAKE_TOKEN})`);
}
