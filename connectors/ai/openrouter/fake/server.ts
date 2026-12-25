// A fake OpenRouter API (POST /api/v1/chat/completions) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and key: bind `<url>/api/v1` as the openrouter connection's apiBase)
// Errors follow OpenRouter's shape: {error: {code: <status>, message, metadata?}}. Model no/such-model answers 400,
// fake/busy 429 with retry-after: 7, fake/broke 402 (out of credits), fake/slow answers after 1.5 s; a message with
// "flagged-topic" answers 403 (moderation); fake/late answers 200 with an error body (the provider failed late).
import { asAsked, completions } from "../../../../kit/fake-chat-stream";
import { startFakeHttp } from "../../../../kit/fake-http";
import { completion } from "./chat";

export const FAKE_KEY = "fake-openrouter-key";
export const FLAGGED_WORD = "flagged-topic";

const error = (status: number, message: string, headers?: HeadersInit, metadata?: object) =>
  Response.json({ error: { code: status, message, ...(metadata ? { metadata } : {}) } }, { status, headers });

export function startFakeOpenRouter() {
  let next = 1;
  return startFakeHttp(async (req) => {
    if (req.method !== "POST" || req.path !== "/api/v1/chat/completions") return error(404, "Not Found");
    if (req.headers.get("authorization") !== `Bearer ${FAKE_KEY}`) return error(401, "No auth credentials found");
    const body = req.body ?? {};
    if (!body.model && !body.models) return error(400, "No models provided");
    if (!Array.isArray(body.messages) || !body.messages.length) return error(400, "Input required: specify \"prompt\" or \"messages\"");
    const model = body.model;
    if (model === "no/such-model") return error(400, `${model} is not a valid model ID`);
    if (model === "fake/busy") return error(429, "Rate limit exceeded: free-models-per-min.", { "retry-after": "7" });
    if (model === "fake/broke") return error(402, "Insufficient credits. Add more using https://openrouter.ai/credits");
    if (model === "fake/slow") await Bun.sleep(1500);
    if (model === "fake/late") return Response.json({ error: { code: 502, message: "Provider returned error" } });
    if (JSON.stringify(body.messages).includes(FLAGGED_WORD))
      return error(403, `${model} requires moderation on OpenRouter. Your input was flagged for "violence".`, undefined, { reasons: ["violence"] });
    const routed = model === "openrouter/auto" ? "fake/routed-model" : body.models?.[0] && model === "fake/down" ? body.models[0] : model;
    return asAsked(completions, req, completion(body, next++, routed));
  });
}

if (import.meta.main) {
  const fake = startFakeOpenRouter();
  console.log(`fake OpenRouter on ${fake.url}/api/v1  (key: ${FAKE_KEY})`);
}
