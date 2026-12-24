// The llm/chat@1 mapping onto the Claude Messages API, shared by anthropic/message@2 and anthropic/count-tokens@1:
// the family's portable messages (assistant toolCalls, role "tool" answers) and tools ({name, inputSchema}) turned
// into Messages API blocks, the request headers (anthropic-version 2023-06-01), and an HTTP answer read into the
// STANDARD.md error codes.

export const API_VERSION = "2023-06-01";
export const DEFAULT_TIMEOUT_MS = 300_000; // a long reply takes minutes

export type ToolCall = { id: string; name: string; input: unknown };
export type Message = {
  role: "user" | "assistant" | "tool";
  content?: unknown;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  isError?: boolean;
};
export type Tool = { name: string; description?: string; inputSchema: Record<string, unknown>; strict?: boolean };
export type ToolChoice = "auto" | "none" | "required" | { name: string };
export type Conn = { apiKey?: string; apiBase?: string };

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

const blocks = (content: unknown): unknown[] =>
  Array.isArray(content) ? content : typeof content === "string" && content ? [{ type: "text", text: content }] : [];

// Portable messages into the API's. Consecutive tool answers become one user turn of tool_result blocks, as the API
// wants every result of a turn's calls in the next user message.
export function claudeMessages(messages: Message[]): { role: "user" | "assistant"; content: unknown }[] {
  const out: { role: "user" | "assistant"; content: unknown }[] = [];
  for (const m of messages) {
    if (m.role === "tool") {
      if (!m.toolCallId) throw fail("invalid_input", "a tool message needs toolCallId: the id of the call it answers");
      const result = {
        type: "tool_result",
        tool_use_id: m.toolCallId,
        content: typeof m.content === "string" || Array.isArray(m.content) ? m.content : JSON.stringify(m.content ?? ""),
        ...(m.isError ? { is_error: true } : {}),
      };
      const prev = out.at(-1);
      if (prev?.role === "user" && Array.isArray(prev.content) && prev.content.every((b: any) => b?.type === "tool_result"))
        prev.content.push(result);
      else out.push({ role: "user", content: [result] });
    } else if (m.role === "assistant" && m.toolCalls?.length) {
      const uses = m.toolCalls.map((c) => ({ type: "tool_use", id: c.id, name: c.name, input: c.input ?? {} }));
      out.push({ role: "assistant", content: [...blocks(m.content), ...uses] });
    } else out.push({ role: m.role, content: m.content ?? "" });
  }
  return out;
}

export const claudeTools = (tools: Tool[] | undefined) =>
  tools?.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema, ...(t.strict ? { strict: true } : {}) }));

export const claudeToolChoice = (c: ToolChoice | undefined) =>
  c === undefined ? undefined : c === "required" ? { type: "any" } : typeof c === "string" ? { type: c } : { type: "tool", name: c.name };

export function claudeSystem(system: string | undefined, cache: boolean | undefined) {
  if (!system) return undefined;
  return cache ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] : system;
}

function errorCode(status: number, type: string, detail: string): string {
  if (status === 429) return /spend|credit|quota/.test(detail) ? "quota_exceeded" : "rate_limited";
  if (status === 402 || type === "billing_error") return "quota_exceeded";
  if (status === 400 || status === 413 || status === 422) return "invalid_input";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 400 && status < 500) return "invalid_input";
  return "upstream_unavailable"; // 500, 529 overloaded
}

// POSTs to the API and answers its JSON, or throws a declared code. The key is cut out of every message.
export async function postClaude(path: string, conn: Conn, body: unknown, timeoutMs?: number): Promise<any> {
  if (!conn.apiKey) throw new Error("the anthropic connection has no apiKey field");
  const base = (conn.apiBase ?? "https://api.anthropic.com").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": conn.apiKey, "anthropic-version": API_VERSION },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `The Claude API did not answer in ${timeoutMs ?? DEFAULT_TIMEOUT_MS} ms`);
    throw fail("upstream_unavailable", `The Claude API did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.ok && json) return json;
  const err = json?.error ?? {};
  const code = errorCode(res.status, String(err.type ?? ""), `${err.details?.error_code ?? ""}`);
  const retry = res.headers.get("retry-after");
  const said = `HTTP ${res.status} ${err.type ?? ""}: ${typeof err.message === "string" ? err.message : "no message"}${code === "rate_limited" && retry ? ` (retry after ${retry} s)` : ""}`;
  throw fail(code, said.split(conn.apiKey).join("***"));
}
