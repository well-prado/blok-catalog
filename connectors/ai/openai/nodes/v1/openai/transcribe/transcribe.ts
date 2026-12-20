// openai/transcribe@1: speech to text with OpenAI (POST {apiBase}/audio/transcriptions, multipart); implements
// audio/transcribe@1. The key comes only from the step's `openai` connection. Nothing changes outside the call: a
// retry only costs another transcription.
import { type Ctx, decodeBase64, fail, postForm } from "../lib/client.ts";

type Input = {
  contentBase64: string;
  contentType?: string;
  filename?: string;
  model?: string;
  language?: string;
  prompt?: string;
  temperature?: number;
};
type Segment = { start: number; end: number; text: string; speaker?: string };
type Output = { text: string; segments?: Segment[]; language?: string; durationSeconds?: number };

const TIMEOUT_MS = 300_000;
const TYPE = /^(audio|video)\/[A-Za-z0-9.+-]+(;.*)?$/;
const FILENAME = /^[^/\\]{1,200}\.[A-Za-z0-9]{2,5}$/;
// OpenAI tells the format by the file name's extension.
const EXTENSIONS: Record<string, string> = {
  mpeg: "mp3", mp3: "mp3", mpga: "mpga", ogg: "ogg", opus: "ogg", wav: "wav", "x-wav": "wav", wave: "wav",
  webm: "webm", flac: "flac", "x-flac": "flac", mp4: "mp4", m4a: "m4a", "x-m4a": "m4a", aac: "m4a",
};

function file(input: Input): File {
  if (typeof input.contentBase64 !== "string") throw fail("invalid_input", "give the audio as contentBase64");
  if (input.contentType != null && !TYPE.test(input.contentType))
    throw fail("invalid_input", "contentType must be an audio/* or video/* media type");
  if (input.filename != null && !FILENAME.test(input.filename))
    throw fail("invalid_input", "filename must be a name with an extension, e.g. note.ogg");
  const bytes = decodeBase64(input.contentBase64, "contentBase64");
  const type = input.contentType?.split(";")[0]!.trim().toLowerCase();
  const sub = type?.split("/")[1] ?? "mpeg";
  return new File([new Uint8Array(bytes)], input.filename ?? `audio.${EXTENSIONS[sub] ?? sub}`, { type: type ?? "audio/mpeg" });
}

// whisper-1 gives segments with verbose_json, the diarize models with diarized_json; the others answer json only.
function format(model: string) {
  if (model.startsWith("whisper")) return "verbose_json";
  if (model.includes("diarize")) return "diarized_json";
  return "json";
}

function toOutput(res: any): Output {
  if (typeof res?.text !== "string") throw fail("upstream_unavailable", "OpenAI answered without a transcript");
  const out: Output = { text: res.text };
  if (Array.isArray(res.segments) && res.segments.length)
    out.segments = res.segments.map((s: any) => ({
      start: Number(s.start),
      end: Number(s.end),
      text: String(s.text ?? "").trim(),
      ...(typeof s.speaker === "string" ? { speaker: s.speaker } : {}),
    }));
  const language = typeof res.language === "string" ? res.language : res.languages?.[0]?.code;
  if (typeof language === "string") out.language = language;
  if (typeof res.duration === "number") out.durationSeconds = res.duration;
  else if (res.usage?.type === "duration" && typeof res.usage.seconds === "number") out.durationSeconds = res.usage.seconds;
  return out;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!ctx.connections?.openai?.apiKey) throw fail("unauthorized", "the openai connection has no apiKey field");
  const audio = file(input);
  const model = input.model ?? "gpt-transcribe";
  const form = new FormData();
  form.set("file", audio);
  form.set("model", model);
  form.set("response_format", format(model));
  if (format(model) === "verbose_json") form.append("timestamp_granularities[]", "segment");
  if (format(model) === "diarized_json") form.set("chunking_strategy", "auto");
  if (input.language) form.set("language", input.language.split("-")[0]!.toLowerCase()); // ISO-639-1
  if (input.prompt) form.set("prompt", input.prompt);
  if (input.temperature !== undefined) form.set("temperature", String(input.temperature));
  return toOutput(await postForm(ctx, "/audio/transcriptions", form, TIMEOUT_MS));
}
