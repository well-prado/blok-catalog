// A fake ElevenLabs text-to-speech API (POST /v1/text-to-speech/:voiceId) on the shared fake-http kit, for this
// connector's tests. Run alone: bun fake/server.ts   (prints its URL and key: bind them as apiBase and apiKey)
// Answers follow ElevenLabs' documented shapes: the audio bytes, or {detail: {status, message}} (422: {detail: [..]}).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "el-fake-key-0123456789";
export const FAKE_VOICE = "21m00Tcm4TlvDq8Ikwm7";
export const UNKNOWN_VOICE = "voiceThatDoesNotExist";
export const BIG_TEXT = "make it longer than five megabytes"; // answers 5 MB + 1 byte of audio
export const QUOTA_TEXT = "over quota"; // answers 401 quota_exceeded, as ElevenLabs does
export const audioFor = (text: string, format: string) => `FAKE-${format}:${text}`; // ASCII, so tests can compare bytes

const refuse = (status: number, detailStatus: string, message: string) =>
  Response.json({ detail: { status: detailStatus, message } }, { status });

const typeOf = (format: string) =>
  format.startsWith("mp3_") ? "audio/mpeg" : format.startsWith("opus_") ? "audio/ogg" : "application/octet-stream";

export function startFakeElevenLabs() {
  return startFakeHttp((req) => {
    const m = /^\/v1\/text-to-speech\/([^/]+)$/.exec(req.path);
    if (!m || req.method !== "POST") return refuse(404, "not_found", "Not Found");
    if (req.headers.get("xi-api-key") !== FAKE_KEY) return refuse(401, "invalid_api_key", "Invalid API key");
    const text = req.body?.text;
    if (typeof text !== "string" || !text)
      return Response.json({ detail: [{ loc: ["body", "text"], msg: "field required", type: "value_error.missing" }] }, { status: 422 });
    if (m[1] !== FAKE_VOICE) return refuse(404, "voice_not_found", `A voice with the voice_id ${m[1]} was not found.`);
    if (text === QUOTA_TEXT)
      return refuse(401, "quota_exceeded", "This request exceeds your quota of 10000. You have 3 credits remaining.");
    const format = req.query.get("output_format") ?? "mp3_44100_128";
    const audio = text === BIG_TEXT ? new Uint8Array(5 * 1024 * 1024 + 1) : new TextEncoder().encode(audioFor(text, format));
    return new Response(audio, {
      headers: { "content-type": typeOf(format), "character-cost": String(text.length), "request-id": crypto.randomUUID() },
    });
  });
}

if (import.meta.main) {
  const fake = startFakeElevenLabs();
  console.log(`fake ElevenLabs on ${fake.url}  (apiKey: ${FAKE_KEY}, voice: ${FAKE_VOICE})`);
}
