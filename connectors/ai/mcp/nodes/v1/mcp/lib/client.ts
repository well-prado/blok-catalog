// A small MCP client over Streamable HTTP (JSON-RPC 2.0 by POST): initialize, notifications/initialized, then one
// request, then DELETE of the session. A reply may come as application/json or as a text/event-stream whose events
// carry JSON-RPC messages; the one with the request's id is the answer. The server's Mcp-Session-Id goes back on
// every later request, with MCP-Protocol-Version. The connection is { url, token? } (token sent as Bearer).

export type McpConn = { url?: string; token?: string };

export const PROTOCOL_VERSION = "2025-06-18";
const CLIENT = { name: "blok-catalog-mcp", version: "0.1.0" };
export const DEFAULT_TIMEOUT_MS = 60_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// JSON-RPC error codes into STANDARD.md codes. An unknown tool is -32602 by the spec; its message says so.
export function rpcErrorCode(code: number, message: string): string {
  if (code === -32601 || code === -32002) return "not_found";
  if (code === -32602) return /unknown tool|not found|no such tool/i.test(message) ? "not_found" : "invalid_input";
  if (code === -32600 || code === -32700) return "invalid_input";
  return "provider_rejected";
}

function httpErrorCode(status: number): string {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 400 && status < 500) return "invalid_input";
  return "upstream_unavailable";
}

// The JSON-RPC messages of an event stream: each event's data lines joined.
function sseMessages(text: string): any[] {
  const out: any[] = [];
  for (const event of text.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data) continue;
    try {
      out.push(JSON.parse(data));
    } catch {}
  }
  return out;
}

export class McpSession {
  private sessionId: string | null = null;
  private protocol = PROTOCOL_VERSION;
  private negotiated = false;
  private nextId = 1;
  serverInfo: { name: string; version: string } = { name: "", version: "" };

  // Written out, not as parameter properties: Node.js only strips types.
  private conn: { url: string; token?: string };
  private deadline: number; // epoch ms: one budget for the whole exchange

  constructor(conn: { url: string; token?: string }, deadline: number) {
    this.conn = conn;
    this.deadline = deadline;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    if (this.conn.token) h.authorization = `Bearer ${this.conn.token}`;
    if (this.sessionId) h["mcp-session-id"] = this.sessionId;
    if (this.negotiated) h["mcp-protocol-version"] = this.protocol;
    return h;
  }

  private said(message: string) {
    return this.conn.token ? message.split(this.conn.token).join("***") : message;
  }

  // One POST. `acting` says the request may have done something (tools/call), so a lost answer is a timeout.
  private async post(message: object, acting: boolean): Promise<Response & { bodyText: string }> {
    const left = Math.max(1, this.deadline - Date.now());
    try {
      const res = await fetch(this.conn.url, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(left),
      });
      return Object.assign(res, { bodyText: await res.text() });
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", "the MCP server did not answer in time" + (acting ? "; the tool may have run" : ""));
      if (acting && e?.code !== "ConnectionRefused" && e?.code !== "ECONNREFUSED")
        throw fail("timeout", `the MCP server's answer was lost (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the tool may have run`);
      throw fail("upstream_unavailable", `the MCP server did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
    }
  }

  async request(method: string, params: object, acting = false): Promise<any> {
    const id = this.nextId++;
    const res = await this.post({ jsonrpc: "2.0", id, method, params }, acting);
    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    let messages: any[] = [];
    if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) messages = sseMessages(res.bodyText);
    else {
      try {
        const body = JSON.parse(res.bodyText);
        messages = Array.isArray(body) ? body : [body];
      } catch {}
    }
    const answer = messages.find((m) => m && m.id === id && ("result" in m || "error" in m));
    if (answer?.error) {
      const msg = typeof answer.error.message === "string" ? answer.error.message : "no message";
      throw fail(rpcErrorCode(Number(answer.error.code), msg), this.said(`${method}: ${msg} (JSON-RPC ${answer.error.code})`));
    }
    if (!res.ok) {
      const msg = messages[0]?.error?.message ?? (res.bodyText.slice(0, 200) || res.statusText);
      throw fail(httpErrorCode(res.status), this.said(`${method}: HTTP ${res.status}: ${msg}`));
    }
    if (!answer) throw fail("upstream_unavailable", `${method}: the MCP server sent no answer for request ${id}`);
    return answer.result ?? {};
  }

  async notify(method: string): Promise<void> {
    const res = await this.post({ jsonrpc: "2.0", method }, false);
    if (!res.ok) throw fail(httpErrorCode(res.status), this.said(`${method}: HTTP ${res.status}`));
  }

  async open(): Promise<void> {
    const init = await this.request("initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT });
    if (typeof init.protocolVersion === "string") this.protocol = init.protocolVersion;
    this.negotiated = true;
    this.serverInfo = { name: String(init.serverInfo?.name ?? ""), version: String(init.serverInfo?.version ?? "") };
    await this.notify("notifications/initialized");
  }

  // Ends the session on the server; a server that keeps no sessions, or refuses, changes nothing for the caller.
  async close(): Promise<void> {
    if (!this.sessionId) return;
    try {
      await fetch(this.conn.url, { method: "DELETE", headers: this.headers(), signal: AbortSignal.timeout(2_000) });
    } catch {}
  }

  get protocolVersion() {
    return this.protocol;
  }
}

// Opens a session from the step's `mcp` connection, runs `work`, and always closes it.
export async function withSession<T>(ctx: { connections?: { mcp?: McpConn } }, timeoutMs: number | undefined, work: (s: McpSession) => Promise<T>) {
  const conn = ctx.connections?.mcp;
  if (!conn?.url) throw new Error("the mcp connection has no url field");
  const session = new McpSession({ url: conn.url, token: conn.token }, Date.now() + (timeoutMs ?? DEFAULT_TIMEOUT_MS));
  try {
    await session.open();
    return await work(session);
  } finally {
    await session.close();
  }
}
