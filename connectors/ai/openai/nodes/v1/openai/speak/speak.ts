// openai/speak@1: text to speech with OpenAI (POST {apiBase}/audio/speech); implements speech/synthesize@1. The key
// comes only from the step's `openai` connection. Nothing changes outside the call: a retry only costs another
// synthesis.
import { type Ctx, fail, MAX_BYTES, postForBytes } from "../lib/client.ts";

type Format = "mp3" | "opus" | "aac" | "flac" | "wav" | "pcm";
type Input = { text: string; voice: string; model?: string; format?: Format; instructions?: string; speed?: number };
type Output = { contentBase64: string; contentType: string; characters: number };

const TIMEOUT_MS = 120_000;
const VOICE = /^[A-Za-z0-9_-]{1,64}$/;
const TYPES: Record<Format, string> = {
  mp3: "audio/mpeg",
  opus: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
  wav: "audio/wav",
  pcm: "audio/pcm",
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!ctx.connections?.openai?.apiKey) throw fail("unauthorized", "the openai connection has no apiKey field");
  if (typeof input.text !== "string" || !input.text) throw fail("invalid_input", "text is empty");
  if (input.text.length > 4096) throw fail("invalid_input", "text is over 4096 characters: split it");
  if (!VOICE.test(input.voice ?? "")) throw fail("invalid_input", "voice must be a voice name (coral, marin...) or a custom voice id");
  const format = input.format ?? "mp3";
  if (!(format in TYPES)) throw fail("invalid_input", `format ${format} is not one of ${Object.keys(TYPES).join(", ")}`);
  const body = {
    model: input.model ?? "gpt-4o-mini-tts",
    input: input.text,
    voice: input.voice.startsWith("voice_") ? { id: input.voice } : input.voice, // a custom voice goes by id
    response_format: format,
    instructions: input.instructions,
    speed: input.speed,
  };
  const tooBig = "the audio is over 5 MB: send shorter text or a smaller format (mp3, opus)";
  const { bytes } = await postForBytes(ctx, "/audio/speech", body, TIMEOUT_MS, MAX_BYTES, tooBig);
  if (!bytes.length) throw fail("upstream_unavailable", "OpenAI answered no audio");
  return { contentBase64: bytes.toString("base64"), contentType: TYPES[format], characters: input.text.length };
}
