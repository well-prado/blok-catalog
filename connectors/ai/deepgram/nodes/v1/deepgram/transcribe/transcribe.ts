// deepgram/transcribe@1: transcribes recorded audio to text with Deepgram's pre-recorded API (POST /v1/listen).
// The key comes only from the step's `deepgram` connection and travels only in the Authorization header. A pure
// transform: it sends no message and changes nothing, so a retry is safe (it only costs another transcription).

type Input = {
  contentBase64?: string;
  audioBase64?: string;
  contentType?: string;
  url?: string;
  model?: string;
  language?: string;
  diarize?: boolean;
  smartFormat?: boolean;
};
type Ctx = { connections?: { deepgram?: { apiKey?: string; apiBase?: string } } };
type Segment = { start: number; end: number; text: string; speaker?: number };
type Output = { text: string; segments?: Segment[]; durationSeconds: number };

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 120_000; // up to 5 MB uploaded, then transcribed
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function audioBody(input: Input): { body: BodyInit; type: string } {
  const b64 = input.contentBase64 ?? input.audioBase64;
  const given = [input.contentBase64, input.audioBase64, input.url].filter((v) => v !== undefined).length;
  if (given !== 1) throw fail("invalid_input", "give exactly one of contentBase64 (or audioBase64) and url");
  if (input.url !== undefined) {
    if (!/^https?:\/\//.test(input.url)) throw fail("invalid_input", "url must be http(s)");
    return { body: JSON.stringify({ url: input.url }), type: "application/json" };
  }
  const clean = b64!.replace(/\s+/g, "");
  if (!clean || clean.length % 4 === 1 || !BASE64.test(clean)) throw fail("invalid_input", "the audio is not base64");
  const bytes = Buffer.from(clean, "base64");
  if (bytes.length > MAX_BYTES) throw fail("invalid_input", `the audio is ${bytes.length} bytes; at most 5 MB (give a url instead)`);
  return { body: bytes, type: input.contentType ?? "audio/*" };
}

function query(input: Input) {
  const q = new URLSearchParams({ model: input.model ?? "nova-3" });
  if (input.language) q.set("language", input.language);
  if (input.diarize) q.set("diarize", "true");
  q.set("smart_format", String(input.smartFormat ?? true));
  q.set("utterances", "true"); // the segments
  return q;
}

function errorFor(status: number, body: any): Error {
  const msg = body?.err_msg ?? body?.message ?? `HTTP ${status}`;
  const said = `Deepgram: ${msg}${body?.err_code ? ` (${body.err_code})` : ""}`;
  if (status === 401) return fail("unauthorized", said);
  if (status === 402) return fail("quota_exceeded", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 404) return fail("not_found", said);
  if (status === 429) return fail("rate_limited", said);
  if (status >= 400 && status < 500 && status !== 408) return fail("invalid_input", said);
  return fail("upstream_unavailable", said);
}

// Deepgram puts speaker 0 on every utterance even without diarize: the speaker means something only with it.
function toOutput(body: any, diarize: boolean): Output {
  const alt = body?.results?.channels?.[0]?.alternatives?.[0];
  const duration = body?.metadata?.duration;
  if (typeof alt?.transcript !== "string" || typeof duration !== "number")
    throw fail("upstream_unavailable", "Deepgram answered without a transcript");
  const out: Output = { text: alt.transcript, durationSeconds: duration };
  const utterances = body.results.utterances;
  if (Array.isArray(utterances) && utterances.length)
    out.segments = utterances.map((u: any) => ({
      start: u.start,
      end: u.end,
      text: u.transcript,
      ...(diarize && Number.isInteger(u.speaker) ? { speaker: u.speaker } : {}),
    }));
  return out;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.deepgram;
  if (!conn?.apiKey) throw fail("unauthorized", "the deepgram connection has no apiKey field");
  const { body, type } = audioBody(input);
  const base = (conn.apiBase ?? "https://api.deepgram.com").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/v1/listen?${query(input)}`, {
      method: "POST",
      headers: { authorization: `Token ${conn.apiKey}`, "content-type": type, accept: "application/json" },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Deepgram did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `Deepgram did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {}
  if (!res.ok) throw errorFor(res.status, parsed);
  return toOutput(parsed, input.diarize === true);
}
