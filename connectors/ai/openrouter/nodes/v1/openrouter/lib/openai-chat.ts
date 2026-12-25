// The llm/chat@1 mapping onto an OpenAI-shaped Chat Completions API (Azure OpenAI and OpenRouter keep one copy each,
// since a node imports only its own connector's files). It turns the family's portable input (messages with
// toolCalls / role "tool", tools with inputSchema, schema) into the request body, reads the reply back into the
// family's output, and turns an HTTP answer into the STANDARD.md error codes.
import { isEventStream, readChatStream, STREAMED, type Write } from "./stream";

export type ToolCall = { id: string; name: string; input: unknown };
export type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content?: unknown;
  toolCalls?: ToolCall[];
  toolCallId?: string;
};
export type Tool = { name: string; description?: string; inputSchema: Record<string, unknown>; strict?: boolean };
export type ToolChoice = "auto" | "none" | "required" | { name: string };
export type ChatInput = {
  model: string;
  system?: string;
  messages: Message[];
  maxTokens?: number;
  temperature?: number;
  schema?: Record<string, unknown>;
  schemaName?: string;
  tools?: Tool[];
  toolChoice?: ToolChoice;
  timeoutMs?: number;
};
export type ChatOutput = {
  text: string;
  json?: unknown;
  toolCalls?: ToolCall[];
  stopReason: string;
  refusal?: string;
  message: { role: "assistant"; content: string; toolCalls?: ToolCall[] };
  usage: { input: number; output: number };
};

export const DEFAULT_TIMEOUT_MS = 300_000; // a long completion takes minutes

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

const text = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v ?? ""));

function toMessage(m: Message): Record<string, unknown> {
  if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId, content: text(m.content) };
  if (m.role === "assistant" && m.toolCalls?.length)
    return {
      role: "assistant",
      content: m.content ?? null,
      tool_calls: m.toolCalls.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
      })),
    };
  return { role: m.role, content: m.content ?? "" };
}

const toolChoice = (c: ToolChoice | undefined) =>
  c === undefined ? undefined : typeof c === "string" ? c : { type: "function", function: { name: c.name } };

// The request body, minus the model when the URL names it (Azure's deployment).
export function chatBody(input: ChatInput, opts: { model: boolean }): Record<string, unknown> {
  return {
    ...(opts.model ? { model: input.model } : {}),
    messages: [...(input.system ? [{ role: "system", content: input.system }] : []), ...input.messages.map(toMessage)],
    max_completion_tokens: input.maxTokens,
    temperature: input.temperature,
    tools: input.tools?.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.inputSchema, ...(t.strict ? { strict: true } : {}) },
    })),
    tool_choice: toolChoice(input.toolChoice),
    response_format: input.schema && {
      type: "json_schema",
      json_schema: { name: input.schemaName ?? "output", schema: input.schema, strict: true },
    },
  };
}

// The family's stop reasons (Anthropic's words, shared by every llm/chat@1 node).
const STOP: Record<string, string> = { stop: "end_turn", tool_calls: "tool_use", function_call: "tool_use", length: "max_tokens", content_filter: "refusal" };

export function chatOutput(res: any, input: ChatInput): ChatOutput {
  const choice = res?.choices?.[0] ?? {};
  const msg = choice.message ?? {};
  const out: ChatOutput = {
    text: typeof msg.content === "string" ? msg.content : "",
    stopReason: STOP[choice.finish_reason] ?? String(choice.finish_reason ?? "unknown"),
    message: { role: "assistant", content: "" },
    usage: { input: res?.usage?.prompt_tokens ?? 0, output: res?.usage?.completion_tokens ?? 0 },
  };
  out.message.content = out.text;
  if (typeof msg.refusal === "string" && msg.refusal) {
    out.refusal = msg.refusal;
    out.stopReason = "refusal";
  }
  const calls: ToolCall[] = (Array.isArray(msg.tool_calls) ? msg.tool_calls : []).map((c: any) => {
    let args: unknown = {};
    try {
      args = JSON.parse(c?.function?.arguments || "{}");
    } catch {
      args = { _raw: String(c?.function?.arguments) }; // cut by maxTokens: stopReason says so
    }
    return { id: String(c?.id ?? ""), name: String(c?.function?.name ?? ""), input: args };
  });
  if (calls.length) {
    out.toolCalls = calls;
    out.message.toolCalls = calls;
  }
  if (input.schema && out.text) {
    try {
      out.json = JSON.parse(out.text);
    } catch {} // cut by maxTokens: stopReason says so, and text keeps what came
  }
  return out;
}

// How a service answers an error, read into STANDARD.md codes. `classify` lets a connector name its own cases first.
export type ErrorInfo = { status: number; code: string; type: string; message: string };
export type Classify = (e: ErrorInfo) => string | undefined;

export function errorCode(e: ErrorInfo, classify?: Classify): string {
  const own = classify?.(e);
  if (own) return own;
  const what = `${e.code} ${e.type} ${e.message}`;
  if (/content_filter|ResponsibleAIPolicyViolation|content management policy/i.test(what)) return "provider_rejected";
  if (/insufficient_quota|quota|credit|billing/i.test(`${e.code} ${e.type}`) || e.status === 402) return "quota_exceeded";
  if (e.status === 429) return "rate_limited";
  if (e.status === 400 || e.status === 413 || e.status === 422) return "invalid_input";
  if (e.status === 401) return "unauthorized";
  if (e.status === 403) return "forbidden";
  if (e.status === 404) return "not_found";
  if (e.status === 409) return "conflict";
  if (e.status === 408 || e.status === 504) return "timeout";
  if (e.status >= 400 && e.status < 500) return "invalid_input";
  return "upstream_unavailable";
}

// POSTs JSON and answers the parsed reply, or throws a declared code. `secret` is cut out of every message. With
// `write` it asks for the reply in pieces, hands on each one's text, and answers the same reply put together.
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  opts: { service: string; secret: string; timeoutMs?: number; classify?: Classify; write?: Write },
): Promise<any> {
  // Never the error's own message: it can carry the URL.
  const lost = (e: any) => {
    if (e?.name === "TimeoutError") return fail("timeout", `${opts.service} did not answer in ${opts.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms`);
    return fail("upstream_unavailable", `${opts.service} did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  };
  let res: Response;
  let raw = "";
  let streamed = false;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(opts.write ? { ...(body as object), ...STREAMED } : body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    streamed = opts.write !== undefined && res.ok && isEventStream(res);
    if (!streamed) raw = await res.text();
  } catch (e) {
    throw lost(e);
  }
  let json: any = null;
  if (streamed) json = await readChatStream(res, opts.write!, lost);
  else
    try {
      json = JSON.parse(raw);
    } catch {}
  // OpenRouter can answer 200 with an error in the body when the provider failed after the request was accepted.
  const err = json?.error;
  if (res.ok && json && !err) {
    const text = json.choices?.[0]?.message?.content;
    if (opts.write && !streamed && typeof text === "string" && text) await opts.write({ text }); // it came whole
    return json;
  }
  const status = res.ok ? Number(err?.code) || 502 : res.status;
  const info: ErrorInfo = {
    status,
    code: String(err?.code ?? err?.innererror?.code ?? ""),
    type: String(err?.type ?? err?.innererror?.code ?? ""),
    // A 401 message can echo part of the key: never pass it on.
    message: status === 401 ? "the API key was refused" : typeof err?.message === "string" ? err.message : "no message",
  };
  const code = errorCode(info, opts.classify);
  const retry = res.headers.get("retry-after");
  const said = `HTTP ${status}${info.code ? ` ${info.code}` : ""}: ${info.message}${code === "rate_limited" && retry ? ` (retry after ${retry} s)` : ""}`;
  throw fail(code, opts.secret ? said.split(opts.secret).join("***") : said);
}
