// elevenlabs/speak@1: reads text aloud with ElevenLabs text-to-speech (POST /v1/text-to-speech/:voice).
// The key comes only from the step's `elevenlabs` connection and travels only in the xi-api-key header. A pure
// transform: it sends no message and changes nothing, so a retry is safe (it only costs another synthesis).

type VoiceSettings = { stability?: number; similarityBoost?: number; style?: number; speed?: number; useSpeakerBoost?: boolean };
type Input = { text: string; voice: string; model?: string; outputFormat?: string; languageCode?: string; voiceSettings?: VoiceSettings };
type Ctx = { connections?: { elevenlabs?: { apiKey?: string; apiBase?: string } } };
type Output = { contentBase64: string; contentType: string; characters: number };

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
const VOICE = /^[A-Za-z0-9_-]{1,64}$/;
const FORMAT = /^(mp3|opus|pcm|wav|ulaw|alaw)_[0-9]+(_[0-9]+)?$/;
const TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  opus: "audio/ogg",
  pcm: "audio/pcm",
  wav: "audio/wav",
  ulaw: "audio/basic",
  alaw: "audio/alaw",
};

const OWN = new WeakSet<Error>();
const fail = (code: string, message: string) => {
  const e = Object.assign(new Error(message), { code });
  OWN.add(e);
  return e;
};

function requestBody(input: Input) {
  const s = input.voiceSettings;
  return JSON.stringify({
    text: input.text,
    model_id: input.model ?? "eleven_multilingual_v2",
    language_code: input.languageCode,
    voice_settings: s && {
      stability: s.stability,
      similarity_boost: s.similarityBoost,
      style: s.style,
      speed: s.speed,
      use_speaker_boost: s.useSpeakerBoost,
    },
  });
}

function errorFor(status: number, text: string): Error {
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  const d = body?.detail;
  const said = Array.isArray(d)
    ? `ElevenLabs: ${d.map((v: any) => `${(v?.loc ?? []).join(".")}: ${v?.msg}`).join("; ")}`
    : `ElevenLabs: ${d?.message ?? `HTTP ${status}`}${d?.status ? ` (${d.status})` : ""}`;
  if (d?.status === "quota_exceeded" || status === 402) return fail("quota_exceeded", said);
  if (d?.status === "voice_not_found" || status === 404) return fail("not_found", said);
  if (status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 429) return fail("rate_limited", said);
  if (status >= 400 && status < 500 && status !== 408) return fail("invalid_input", said);
  return fail("upstream_unavailable", said);
}

// Reads the audio, giving up as soon as it passes 5 MB rather than holding all of it.
async function readCapped(res: Response): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body!.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw fail("invalid_input", "the audio is over 5 MB: send shorter text or a lower-bitrate outputFormat");
    }
    chunks.push(value);
  }
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.elevenlabs;
  if (!conn?.apiKey) throw fail("unauthorized", "the elevenlabs connection has no apiKey field");
  if (!input.text) throw fail("invalid_input", "text is empty");
  if (!VOICE.test(input.voice ?? "")) throw fail("invalid_input", "voice must be an ElevenLabs voice_id");
  const format = input.outputFormat ?? "mp3_44100_128";
  if (!FORMAT.test(format)) throw fail("invalid_input", `outputFormat ${format} is not codec_samplerate[_bitrate]`);
  const base = (conn.apiBase ?? "https://api.elevenlabs.io").replace(/\/+$/, "");
  let res: Response;
  let audio: Buffer;
  try {
    res = await fetch(`${base}/v1/text-to-speech/${input.voice}?output_format=${format}`, {
      method: "POST",
      headers: { "xi-api-key": conn.apiKey, "content-type": "application/json" },
      body: requestBody(input),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw errorFor(res.status, await res.text());
    audio = await readCapped(res);
  } catch (e: any) {
    if (OWN.has(e)) throw e; // already one of the declared errors
    if (e?.name === "TimeoutError") throw fail("timeout", `ElevenLabs did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `ElevenLabs did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  const header = res.headers.get("content-type") ?? "";
  const cost = Number(res.headers.get("character-cost"));
  return {
    contentBase64: audio.toString("base64"),
    contentType: header.startsWith("audio/") ? header.split(";")[0]! : TYPES[format.split("_")[0]!]!,
    characters: Number.isInteger(cost) && cost >= 0 && res.headers.has("character-cost") ? cost : input.text.length,
  };
}
