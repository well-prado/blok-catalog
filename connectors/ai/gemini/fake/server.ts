// A fake Gemini API (generateContent, embedContent and batchEmbedContents) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind `<url>/v1beta` as the gemini connection's apiBase)
// Answers follow the documented shapes: {candidates, usageMetadata}, {embedding: {values}, usageMetadata}, or
// {error: {code, message, status, details?}}. The key is read only from the x-goog-api-key header. A token here is a
// word. The reply echoes the last turn's text, or, with responseJsonSchema, a value that fits the schema;
// maxOutputTokens cuts it (finishReason MAX_TOKENS).
import { asAsked, gemini } from "../../../../kit/fake-chat-stream";
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-gemini-key";
export const UNKNOWN_MODEL = "no-such-model"; // answers 404 NOT_FOUND
export const BUSY_MODEL = "fake-busy"; // answers 429 RESOURCE_EXHAUSTED with a RetryInfo of 7s

const error = (code: number, status: string, message: string, details?: unknown[]) =>
  Response.json({ error: { code, message, status, ...(details && { details }) } }, { status: code });

const words = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v)).split(/\s+/).filter(Boolean);
const textOf = (content: any) => (content?.parts ?? []).map((p: any) => p?.text ?? "").join(" ");

// A value that fits a JSON Schema: what a structured-output answer looks like.
export function sample(s: any): unknown {
  if (Array.isArray(s?.enum)) return s.enum[0];
  if (s?.type === "object") return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, sample(v)]));
  if (s?.type === "array") return [sample(s.items)];
  return { string: "text", number: 1, integer: 1, boolean: true }[s?.type as string] ?? null;
}

// A vector per text, the same for the same text.
export const fakeVector = (text: string) => [text.length / 100, words(text).length / 10, (text.charCodeAt(0) % 100) / 100];

function generate(body: any, model: string) {
  const { contents, generationConfig: config = {}, systemInstruction } = body;
  if (!Array.isArray(contents) || !contents.length)
    return error(400, "INVALID_ARGUMENT", "* GenerateContentRequest.contents: contents is not specified");
  // What Gemini 3 checks: the first call of each model turn comes back signed, and each answer names a call made before.
  const missing = contents.findIndex((c: any) => c.role === "model" && c.parts.some((p: any) => p.functionCall) && !c.parts.find((p: any) => p.functionCall).thoughtSignature);
  if (missing >= 0) return error(400, "INVALID_ARGUMENT", `Function call in the ${missing + 1}. content block is missing a thought_signature.`);
  const answers = contents.at(-1).parts.filter((p: any) => p.functionResponse).map((p: any) => p.functionResponse);
  const mode = body.toolConfig?.functionCallingConfig?.mode;
  if (body.tools?.length && mode !== "NONE" && !answers.length) {
    const calls = body.tools[0].functionDeclarations.map((f: any, k: number) => ({ functionCall: { id: `fc_${k}`, name: f.name, args: sample(f.parametersJsonSchema) }, ...(k ? {} : { thoughtSignature: "c2ln" }) }));
    return Response.json({ candidates: [{ content: { role: "model", parts: calls }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 5 }, modelVersion: model });
  }
  const whole = answers.length ? `tools said: ${JSON.stringify(answers.map((a: any) => a.response))}` :
    config.responseMimeType === "application/json" && config.responseJsonSchema
      ? JSON.stringify(sample(config.responseJsonSchema), null, 1)
      : `echo: ${words(textOf(contents.at(-1))).join(" ")}`;
  const tokens = words(whole);
  const max = config.maxOutputTokens;
  const cut = typeof max === "number" && tokens.length > max;
  const prompt = words(textOf(systemInstruction)).length + contents.reduce((sum: number, c: any) => sum + words(textOf(c)).length, 0);
  const reply = cut ? max : tokens.length;
  return Response.json({
    candidates: [
      { content: { parts: [{ text: cut ? tokens.slice(0, max).join(" ") : whole }], role: "model" }, finishReason: cut ? "MAX_TOKENS" : "STOP", index: 0 },
    ],
    usageMetadata: { promptTokenCount: prompt, candidatesTokenCount: reply, totalTokenCount: prompt + reply },
    modelVersion: model,
    responseId: "fake-response",
  });
}

function embed(body: any) {
  const text = textOf(body.content);
  if (!text) return error(400, "INVALID_ARGUMENT", "* EmbedContentRequest.content: content is not specified");
  return Response.json({ embedding: { values: fakeVector(text) }, usageMetadata: { promptTokenCount: words(text).length } });
}

function batchEmbed(body: any) {
  const requests = body.requests;
  if (!Array.isArray(requests) || !requests.length)
    return error(400, "INVALID_ARGUMENT", "* BatchEmbedContentsRequest.requests: requests is not specified");
  return Response.json({ embeddings: requests.map((r: any) => ({ values: fakeVector(textOf(r?.content)) })) });
}

export function startFakeGemini() {
  return startFakeHttp((req) => {
    const m = /^\/v1beta\/(?:models|tunedModels)\/([^/:]+):(generateContent|streamGenerateContent|embedContent|batchEmbedContents)$/.exec(req.path);
    if (!m || req.method !== "POST") return error(404, "NOT_FOUND", `The requested URL ${req.path} was not found on this server.`);
    if (req.headers.get("x-goog-api-key") !== FAKE_KEY)
      return error(400, "INVALID_ARGUMENT", "API key not valid. Please pass a valid API key.");
    const [, model, method] = m;
    if (model === UNKNOWN_MODEL)
      return error(404, "NOT_FOUND", `models/${model} is not found for API version v1beta, or is not supported for ${method}.`);
    if (model === BUSY_MODEL)
      return error(429, "RESOURCE_EXHAUSTED", "Resource has been exhausted (e.g. check quota).", [
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "7s" },
      ]);
    if (method === "batchEmbedContents") return batchEmbed(req.body ?? {});
    return method === "embedContent" ? embed(req.body ?? {}) : asAsked(gemini, req, generate(req.body ?? {}, model!));
  });
}

if (import.meta.main) {
  const fake = startFakeGemini();
  console.log(`fake Gemini on ${fake.url}/v1beta  (key: ${FAKE_KEY})`);
}
