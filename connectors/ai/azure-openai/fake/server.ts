// A fake Azure OpenAI resource (deployments' Chat Completions and Embeddings) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the azure-openai connection's endpoint and apiKey)
// Errors follow Azure's shapes: {error: {code, message, innererror?}}. Deployment no-such-deployment answers 404
// DeploymentNotFound, fake-busy 429 with retry-after: 7, fake-slow answers after 1.5 s; a message with "forbidden-topic"
// answers 400 content_filter (ResponsibleAIPolicyViolation).
import { asAsked, completions } from "../../../../kit/fake-chat-stream";
import { startFakeHttp } from "../../../../kit/fake-http";
import { completion, countWords, fakeVector } from "./chat";

export const FAKE_KEY = "fake-azure-key";
export const UNKNOWN_DEPLOYMENT = "no-such-deployment";
export const BUSY_DEPLOYMENT = "fake-busy";
export const SLOW_DEPLOYMENT = "fake-slow";
export const FILTERED_WORD = "forbidden-topic";

const error = (status: number, code: string, message: string, extra: object = {}, headers?: HeadersInit) =>
  Response.json({ error: { code, message, ...extra } }, { status, headers });

export function startFakeAzure() {
  let next = 1;
  return startFakeHttp(async (req) => {
    const m = /^\/openai\/deployments\/([^/]+)\/(chat\/completions|embeddings)$/.exec(req.path);
    if (req.method !== "POST" || !m) return error(404, "404", "Resource not found");
    if (req.headers.get("api-key") !== FAKE_KEY)
      return error(401, "401", "Access denied due to invalid subscription key or wrong API endpoint.");
    if (!req.query.get("api-version")) return error(404, "404", "Resource not found");
    const deployment = decodeURIComponent(m[1]!);
    if (deployment === UNKNOWN_DEPLOYMENT)
      return error(404, "DeploymentNotFound", "The API deployment for this resource does not exist.");
    if (deployment === BUSY_DEPLOYMENT)
      return error(429, "429", "Requests to the ChatCompletions_Create Operation have exceeded call rate limit.", {}, { "retry-after": "7" });
    if (deployment === SLOW_DEPLOYMENT) await Bun.sleep(1500);
    const body = req.body ?? {};
    if (m[2] === "embeddings") {
      const list = typeof body.input === "string" ? [body.input] : body.input;
      if (!Array.isArray(list) || !list.length) return error(400, "invalid_request_error", "'$.input' is invalid.");
      return Response.json({
        object: "list",
        data: list.map((s: string, index: number) => ({ object: "embedding", index, embedding: fakeVector(s) })).reverse(),
        usage: { prompt_tokens: countWords(list), total_tokens: countWords(list) },
      });
    }
    if (!Array.isArray(body.messages) || !body.messages.length) return error(400, "BadRequest", "messages: [] is too short");
    if (JSON.stringify(body.messages).includes(FILTERED_WORD))
      return error(400, "content_filter", "The response was filtered due to the prompt triggering Azure OpenAI's content management policy.", {
        param: "prompt",
        status: 400,
        innererror: { code: "ResponsibleAIPolicyViolation", content_filter_result: { hate: { filtered: true, severity: "high" } } },
      });
    return asAsked(completions, req, completion(body, next++, deployment));
  });
}

if (import.meta.main) {
  const fake = startFakeAzure();
  console.log(`fake Azure OpenAI on ${fake.url}  (key: ${FAKE_KEY})`);
}
