// A fake OpenAI API (Chat Completions and Embeddings) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind `<url>/v1` as the openai connection's apiBase)
// Answers follow OpenAI's documented shapes: a chat.completion, an embedding list, or {error: {message, type, param, code}}.
// A token here is a word. The reply echoes the last message, or, with a json_schema response_format, a value that
// fits the schema; max_completion_tokens cuts it and answers finish_reason "length".
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-openai-key";
export const UNKNOWN_MODEL = "no-such-model"; // answers 404 model_not_found
export const BUSY_MODEL = "fake-busy"; // answers 429 with retry-after: 7
export const FAKE_CREATED = 1_700_000_000;

const error = (status: number, message: string, type: string, code: string | null = null, headers?: HeadersInit) =>
  Response.json({ error: { message, type, param: null, code } }, { status, headers });

const words = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v)).split(/\s+/).filter(Boolean);

// A value that fits a JSON Schema: what a structured-output answer looks like.
export function sample(s: any): unknown {
  if (Array.isArray(s?.enum)) return s.enum[0];
  if (s?.type === "object") return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, sample(v)]));
  if (s?.type === "array") return [sample(s.items)];
  return { string: "text", number: 1, integer: 1, boolean: true }[s?.type as string] ?? null;
}

function chat(body: any, n: number) {
  const { model, messages, max_completion_tokens: max, response_format: format } = body;
  if (!Array.isArray(messages) || !messages.length)
    return error(400, "[] is too short - 'messages'", "invalid_request_error");
  const whole =
    format?.type === "json_schema"
      ? JSON.stringify(sample(format.json_schema?.schema), null, 1)
      : `echo: ${words(messages.at(-1)?.content).join(" ")}`;
  const tokens = words(whole);
  const cut = typeof max === "number" && tokens.length > max;
  const content = cut ? tokens.slice(0, max).join(" ") : whole;
  const prompt = messages.reduce((sum: number, m: any) => sum + words(m.content).length, 0);
  const completion = cut ? max : tokens.length;
  return Response.json({
    id: `chatcmpl-fake${n}`,
    object: "chat.completion",
    created: FAKE_CREATED,
    model,
    choices: [
      { index: 0, message: { role: "assistant", content, refusal: null }, logprobs: null, finish_reason: cut ? "length" : "stop" },
    ],
    usage: { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion },
  });
}

// A vector per text, the same for the same text.
export const fakeVector = (text: string) => [text.length / 100, words(text).length / 10, (text.charCodeAt(0) % 100) / 100];

function embeddings(body: any) {
  const list = typeof body.input === "string" ? [body.input] : body.input;
  if (!Array.isArray(list) || !list.length || list.some((s) => typeof s !== "string" || !s))
    return error(400, "'$.input' is invalid. Please check the API reference.", "invalid_request_error");
  const tokens = list.reduce((sum: number, s: string) => sum + words(s).length, 0);
  return Response.json({
    object: "list",
    model: body.model,
    data: list.map((s: string, index: number) => ({ object: "embedding", index, embedding: fakeVector(s) })),
    usage: { prompt_tokens: tokens, total_tokens: tokens },
  });
}

export function startFakeOpenAI() {
  let next = 1;
  return startFakeHttp((req) => {
    if (req.method !== "POST" || !["/v1/chat/completions", "/v1/embeddings"].includes(req.path))
      return error(404, `Invalid URL (${req.method} ${req.path})`, "invalid_request_error");
    const key = /^Bearer (.*)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
    if (key !== FAKE_KEY) // OpenAI echoes a masked key: the node must not pass it on
      return error(401, `Incorrect API key provided: ${key.slice(0, 3)}***${key.slice(-4)}.`, "invalid_request_error", "invalid_api_key");
    const model = req.body?.model;
    if (!model) return error(400, "you must provide a model parameter", "invalid_request_error");
    if (model === UNKNOWN_MODEL)
      return error(404, `The model \`${model}\` does not exist or you do not have access to it.`, "invalid_request_error", "model_not_found");
    if (model === BUSY_MODEL)
      return error(429, `Rate limit reached for ${model} on requests per min. Please try again in 7s.`, "requests", "rate_limit_exceeded", {
        "retry-after": "7",
      });
    return req.path === "/v1/embeddings" ? embeddings(req.body) : chat(req.body, next++);
  });
}

if (import.meta.main) {
  const fake = startFakeOpenAI();
  console.log(`fake OpenAI on ${fake.url}/v1  (key: ${FAKE_KEY})`);
}
