// A fake Claude Messages API for anthropic/message@2 and anthropic/count-tokens@1 (POST /v1/messages and
// /v1/messages/count_tokens) on the shared fake-http kit. Run alone: bun fake/server-v2.ts
// It wants anthropic-version 2023-06-01. A token here is a word. Replies: with tools (tool_choice not none) and no
// tool_result yet, a tool_use of the named or first tool with arguments that fit its input_schema (stop_reason
// tool_use); after a tool_result, "tool said: ..." (each tool_result must answer a tool_use of the turn before); with
// output_config.format json_schema, a value that fits the schema; else an echo of the last message. A cache_control
// system block is written to the cache once and read after. Every reply starts with an empty thinking block.
// Models: no-such-model 404, fake-busy 429 (retry-after: 7), fake-slow answers after 1.5 s, fake-no-forced refuses
// tool_choice any/tool with a 400 (as Claude Opus 5.5 does), fake-refuse answers stop_reason refusal.
import { asAsked, claude } from "../../../../kit/fake-chat-stream";
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-anthropic-key";
export const API_VERSION = "2023-06-01";

const error = (status: number, type: string, message: string, headers?: HeadersInit, details?: object) =>
  Response.json({ type: "error", error: { type, message, ...(details ? { details } : {}) }, request_id: "req_fake" }, { status, headers });

const words = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v)).split(/\s+/).filter(Boolean);
const systemText = (s: unknown) => (typeof s === "string" ? s : Array.isArray(s) ? s.map((b: any) => b.text).join(" ") : "");

export function sample(s: any): unknown {
  if (Array.isArray(s?.enum)) return s.enum[0];
  if (s?.type === "object") return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, sample(v)]));
  if (s?.type === "array") return [sample(s.items)];
  return { string: "text", number: 1, integer: 1, boolean: true }[s?.type as string] ?? null;
}

// The request's mistakes the real API answers 400 for, as far as the node can make them.
function badRequest(body: any): string | null {
  const { messages, tools, tool_choice: choice, model } = body;
  if (!Array.isArray(messages) || !messages.length) return "messages: at least one message is required";
  if (messages[0].role !== "user") return "messages: first message must use the \"user\" role";
  for (const [i, m] of messages.entries()) {
    if (!["user", "assistant"].includes(m.role)) return `messages.${i}.role: Input should be 'user' or 'assistant'`;
    const results = Array.isArray(m.content) ? m.content.filter((b: any) => b?.type === "tool_result") : [];
    const prev = messages[i - 1];
    const asked = new Set((Array.isArray(prev?.content) ? prev.content : []).filter((b: any) => b?.type === "tool_use").map((b: any) => b.id));
    for (const r of results) if (!asked.has(r.tool_use_id)) return `messages.${i}: unexpected \`tool_use_id\` found in \`tool_result\` blocks: ${r.tool_use_id}`;
  }
  for (const t of tools ?? []) if (!t.name || !t.input_schema) return "tools.0.input_schema: Field required";
  if (model === "fake-no-forced" && (choice?.type === "any" || choice?.type === "tool"))
    return 'tool_choice: type "tool" and "any" are not supported for this model.';
  return null;
}

export function startFakeAnthropicV2() {
  let next = 1;
  const cached = new Set<string>();
  return startFakeHttp(async (req) => {
    const counting = req.path === "/v1/messages/count_tokens";
    if (req.method !== "POST" || (req.path !== "/v1/messages" && !counting)) return error(404, "not_found_error", "Not Found");
    if (req.headers.get("x-api-key") !== FAKE_KEY) return error(401, "authentication_error", "invalid x-api-key");
    if (req.headers.get("anthropic-version") !== API_VERSION) return error(400, "invalid_request_error", "anthropic-version: unexpected value");
    const body = req.body ?? {};
    if (!body.model) return error(400, "invalid_request_error", "model: Field required");
    if (!counting && typeof body.max_tokens !== "number") return error(400, "invalid_request_error", "max_tokens: Field required");
    const bad = badRequest(body);
    if (bad) return error(400, "invalid_request_error", bad);
    if (body.model === "no-such-model") return error(404, "not_found_error", `model: ${body.model}`);
    if (body.model === "fake-busy") return error(429, "rate_limit_error", "Number of requests has exceeded your rate limit.", { "retry-after": "7" });
    if (body.model === "fake-slow") await Bun.sleep(1500);

    const sys = systemText(body.system);
    const input = words(sys).length + body.messages.reduce((n: number, m: any) => n + words(m.content).length, 0) + words(body.tools).length;
    if (counting) return Response.json({ input_tokens: input });

    const isCached = Array.isArray(body.system) && body.system.some((b: any) => b.cache_control?.type === "ephemeral");
    const cacheRead = isCached && cached.has(sys) ? words(sys).length : 0;
    const cacheWrite = isCached && !cached.has(sys) ? words(sys).length : 0;
    if (isCached) cached.add(sys);
    const usage = { input_tokens: input - cacheRead - cacheWrite, cache_creation_input_tokens: cacheWrite, cache_read_input_tokens: cacheRead };
    const reply = (content: object[], stop: string, out: number, extra: object = {}) =>
      asAsked(claude, req, Response.json({
        id: `msg_fake${next}`,
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "thinking", thinking: "", signature: "fake-signature" }, ...content],
        stop_reason: stop,
        stop_sequence: null,
        ...extra,
        usage: { ...usage, output_tokens: out },
      }));
    if (body.model === "fake-refuse") return reply([], "refusal", 0, { stop_details: { type: "refusal", category: "cyber", explanation: "declined" } });

    const last = body.messages.at(-1);
    const result = Array.isArray(last.content) ? last.content.find((b: any) => b?.type === "tool_result") : undefined;
    if (body.tools?.length && body.tool_choice?.type !== "none" && !result) {
      const tool = body.tools.find((t: any) => t.name === body.tool_choice?.name) ?? body.tools[0];
      return reply([{ type: "tool_use", id: `toolu_fake${next++}`, name: tool.name, input: sample(tool.input_schema) }], "tool_use", 5);
    }
    next++;
    const whole =
      body.output_config?.format?.type === "json_schema"
        ? JSON.stringify(sample(body.output_config.format.schema))
        : result
          ? `tool said: ${words(result.content).join(" ")}`
          : `echo: ${words(last.content).join(" ")}`;
    const tokens = words(whole);
    const cut = tokens.length > body.max_tokens;
    return reply([{ type: "text", text: (cut ? tokens.slice(0, body.max_tokens) : tokens).join(" ") }], cut ? "max_tokens" : "end_turn", cut ? body.max_tokens : tokens.length);
  });
}

if (import.meta.main) {
  const fake = startFakeAnthropicV2();
  console.log(`fake Claude API (message@2) on ${fake.url}  (key: ${FAKE_KEY})`);
}
