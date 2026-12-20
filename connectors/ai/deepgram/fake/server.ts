// A fake Deepgram pre-recorded API (POST /v1/listen) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the deepgram connection's apiBase and apiKey)
// Answers follow Deepgram's documented shapes: {metadata, results: {channels, utterances?}} or {err_code, err_msg, request_id}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "dg-fake-key-0123456789";
export const FAKE_TRANSCRIPT = "Olá, quero remarcar minha consulta.";
export const FAKE_DURATION = 3.42;
export const MISSING_URL = "https://media.example.com/missing.ogg"; // a remote audio Deepgram cannot fetch

const refuse = (status: number, err_code: string, err_msg: string) =>
  Response.json({ err_code, err_msg, request_id: "00000000-0000-0000-0000-000000000000" }, { status });

export function startFakeDeepgram() {
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/v1/listen") return refuse(404, "NOT_FOUND", "Not Found");
    if (req.headers.get("authorization") !== `Token ${FAKE_KEY}`) return refuse(401, "INVALID_AUTH", "Invalid credentials.");
    const type = req.headers.get("content-type") ?? "";
    if (type.startsWith("application/json")) {
      const url = req.body?.url;
      if (typeof url !== "string") return refuse(400, "Bad Request", "Invalid JSON body: expected a url.");
      if (url === MISSING_URL) return refuse(400, "REMOTE_CONTENT_ERROR", "Could not fetch the remote media (404).");
    } else if (!req.body) return refuse(400, "Bad Request", "No audio was sent.");
    const diarize = req.query.get("diarize") === "true";
    const utterances = [
      { start: 0.08, end: 1.6, transcript: "Olá,", speaker: 0 },
      { start: 1.7, end: 3.3, transcript: "quero remarcar minha consulta.", speaker: diarize ? 1 : 0 },
    ].map((u) => ({ ...u, confidence: 0.98, channel: 0, words: [], id: crypto.randomUUID() }));
    return Response.json({
      metadata: { request_id: crypto.randomUUID(), duration: FAKE_DURATION, channels: 1, models: [req.query.get("model")] },
      results: {
        channels: [{ alternatives: [{ transcript: FAKE_TRANSCRIPT, confidence: 0.98, words: [] }] }],
        ...(req.query.get("utterances") === "true" ? { utterances } : {}),
      },
    });
  });
}

if (import.meta.main) {
  const fake = startFakeDeepgram();
  console.log(`fake Deepgram on ${fake.url}  (apiKey: ${FAKE_KEY})`);
}
