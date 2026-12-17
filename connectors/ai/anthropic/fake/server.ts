// A fake Claude Messages API (POST /v1/messages) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the anthropic connection's apiBase and apiKey)
// Answers follow the documented shapes: a message {content, stop_reason, usage} or
// {type: "error", error: {type, message}, request_id}. A token here is a word. The reply is an empty thinking block (as
// adaptive thinking answers by default) and a text block echoing the last message; max_tokens cuts it (stop_reason
// "max_tokens").
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-anthropic-key";
export const API_VERSION = "2026-10-21";
export const UNKNOWN_MODEL = "no-such-model"; // answers 404 not_found_error
export const BUSY_MODEL = "fake-busy"; // answers 429 with retry-after: 7

const error = (status: number, type: string, message: string, headers?: HeadersInit) =>
  Response.json({ type: "error", error: { type, message }, request_id: "req_fake" }, { status, headers });

const words = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v)).split(/\s+/).filter(Boolean);

export function startFakeAnthropic() {
  let next = 1;
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/v1/messages") return error(404, "not_found_error", "Not Found");
    if (req.headers.get("x-api-key") !== FAKE_KEY) return error(401, "authentication_error", "invalid x-api-key");
    if (!req.headers.get("anthropic-version")) return error(400, "invalid_request_error", "anthropic-version: header is required");
    const { model, max_tokens: max, system, messages } = req.body ?? {};
    if (!model) return error(400, "invalid_request_error", "model: Field required");
    if (typeof max !== "number") return error(400, "invalid_request_error", "max_tokens: Field required");
    if (!Array.isArray(messages) || !messages.length)
      return error(400, "invalid_request_error", "messages: at least one message is required");
    if (model === UNKNOWN_MODEL) return error(404, "not_found_error", `model: ${model}`);
    if (model === BUSY_MODEL)
      return error(429, "rate_limit_error", "Number of requests has exceeded your rate limit.", { "retry-after": "7" });
    const tokens = words(`echo: ${words(messages.at(-1)?.content).join(" ")}`);
    const cut = tokens.length > max;
    const reply = cut ? tokens.slice(0, max) : tokens;
    const input = words(system).length + messages.reduce((sum: number, m: any) => sum + words(m.content).length, 0);
    return Response.json({
      id: `msg_fake${next++}`,
      type: "message",
      role: "assistant",
      model,
      content: [
        { type: "thinking", thinking: "", signature: "fake-signature" },
        { type: "text", text: reply.join(" ") },
      ],
      stop_reason: cut ? "max_tokens" : "end_turn",
      stop_sequence: null,
      usage: { input_tokens: input, output_tokens: reply.length, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    });
  });
}

if (import.meta.main) {
  const fake = startFakeAnthropic();
  console.log(`fake Claude API on ${fake.url}  (key: ${FAKE_KEY})`);
}
