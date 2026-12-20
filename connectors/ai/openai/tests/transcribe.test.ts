// openai/transcribe@1 against the fake OpenAI API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BUSY_MODEL, FAKE_DURATION, FAKE_KEY, FAKE_TRANSCRIPT, UNKNOWN_MODEL, formOf, startFakeOpenAI } from "../fake/server";
import contract from "../nodes/v1/openai/transcribe/transcribe.contract.json";
import execute from "../nodes/v1/openai/transcribe/transcribe";

const fake = startFakeOpenAI();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const AUDIO = "OggS-fake-voice-note"; // ASCII bytes, so the fake's recorded form holds the audio itself
const B64 = Buffer.from(AUDIO).toString("base64");
const conn = (over: Record<string, unknown> = {}) => ({ openai: { apiKey: FAKE_KEY, apiBase: `${fake.url}/v1`, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:hear", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe(contract.retryable.includes(e.code));
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

function fitsContract(out: any) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
  const seg = properties.segments.items;
  for (const s of out.segments ?? []) {
    for (const k of Object.keys(s)) expect(Object.keys(seg.properties)).toContain(k);
    for (const k of seg.required) expect(s).toHaveProperty(k);
  }
}

test("sends the audio as a named file with gpt-transcribe and json, and answers the text and language", async () => {
  const out = await execute({ contentBase64: B64, contentType: "audio/ogg; codecs=opus", language: "pt-BR" }, ctx());
  expect(out).toEqual({ text: FAKE_TRANSCRIPT, language: "pt" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: "/v1/audio/transcriptions" });
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
  const form = await formOf(req);
  const file = form.get("file") as File;
  expect(file.name).toBe("audio.ogg");
  expect(file.type).toBe("audio/ogg");
  expect(await file.text()).toBe(AUDIO);
  expect(form.get("model")).toBe("gpt-transcribe");
  expect(form.get("response_format")).toBe("json");
  expect(form.get("language")).toBe("pt");
});

test("whisper-1 asks for verbose_json and answers segments, language and duration", async () => {
  const out = await execute({ contentBase64: B64, filename: "call.mp3", model: "whisper-1", prompt: "consulta", temperature: 0.2 }, ctx());
  expect(out).toEqual({
    text: FAKE_TRANSCRIPT,
    segments: [
      { start: 0.08, end: 1.6, text: "Olá," },
      { start: 1.7, end: 3.3, text: "quero remarcar minha consulta." },
    ],
    language: "portuguese",
    durationSeconds: FAKE_DURATION,
  });
  fitsContract(out);
  const form = await formOf(fake.requests[0]!);
  expect((form.get("file") as File).name).toBe("call.mp3");
  expect(form.get("response_format")).toBe("verbose_json");
  expect(form.getAll("timestamp_granularities[]")).toEqual(["segment"]);
  expect(form.get("prompt")).toBe("consulta");
  expect(form.get("temperature")).toBe("0.2");
});

test("the diarize model answers segments with a speaker", async () => {
  const out = await execute({ contentBase64: B64, contentType: "audio/wav", model: "gpt-4o-transcribe-diarize" }, ctx());
  expect(out.segments).toEqual([
    { start: 0.08, end: 1.6, text: "Olá,", speaker: "A" },
    { start: 1.7, end: 3.3, text: "quero remarcar minha consulta.", speaker: "B" },
  ]);
  expect(out.durationSeconds).toBe(FAKE_DURATION);
  fitsContract(out);
  const form = await formOf(fake.requests[0]!);
  expect(form.get("response_format")).toBe("diarized_json");
  expect(form.get("chunking_strategy")).toBe("auto");
  expect((form.get("file") as File).name).toBe("audio.wav");
});

test("no contentType nor filename: sent as audio.mp3", async () => {
  await execute({ contentBase64: B64, model: "gpt-4o-mini-transcribe" }, ctx());
  expect(((await formOf(fake.requests[0]!)).get("file") as File).name).toBe("audio.mp3");
});

describe("refused before any request", () => {
  const nothingSent = async (input: any, c = ctx()) => {
    const e = await failure(execute(input, c));
    expect(fake.requests).toHaveLength(0);
    return e;
  };
  test("not base64: invalid_input", async () => expect((await nothingSent({ contentBase64: "not base64!" })).code).toBe("invalid_input"));
  test("more than 5 MB: invalid_input", async () => {
    const e = await nothingSent({ contentBase64: Buffer.alloc(5 * 1024 * 1024 + 1, 1).toString("base64") });
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("5 MB");
  });
  test("a contentType that is not audio: invalid_input", async () =>
    expect((await nothingSent({ contentBase64: B64, contentType: "text/plain" })).code).toBe("invalid_input"));
  test("a filename without an extension: invalid_input", async () =>
    expect((await nothingSent({ contentBase64: B64, filename: "../note" })).code).toBe("invalid_input"));
  test("no apiKey: unauthorized", async () =>
    expect((await nothingSent({ contentBase64: B64 }, ctx({ connections: conn({ apiKey: undefined }) }))).code).toBe("unauthorized"));
});

describe("errors", () => {
  const scripted = async (status: number, type: string, code: string | null = null) => {
    fake.script({ path: "/v1/audio/transcriptions", status, body: { error: { message: "said by OpenAI", type, param: null, code } } });
    return failure(execute({ contentBase64: B64 }, ctx()));
  };
  test("a file format OpenAI does not read: invalid_input, in its words", async () => {
    const e = await failure(execute({ contentBase64: B64, contentType: "audio/amr" }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("Invalid file format");
  });
  test("a wrong key: unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ contentBase64: B64 }, ctx({ connections: conn({ apiKey: "sk-wrong-key-123" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong");
  });
  test("403: forbidden", async () => expect((await scripted(403, "invalid_request_error")).code).toBe("forbidden"));
  test("an unknown model: not_found", async () =>
    expect((await failure(execute({ contentBase64: B64, model: UNKNOWN_MODEL }, ctx()))).code).toBe("not_found"));
  test("409: conflict", async () => expect((await scripted(409, "invalid_request_error")).code).toBe("conflict"));
  test("429 quota: quota_exceeded", async () => expect((await scripted(429, "insufficient_quota", "insufficient_quota")).code).toBe("quota_exceeded"));
  test("429: rate_limited, with retry-after", async () => {
    const e = await failure(execute({ contentBase64: B64, model: BUSY_MODEL }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 7 s");
  });
  test("a 5xx: upstream_unavailable", async () => expect((await scripted(500, "server_error")).code).toBe("upstream_unavailable"));
  test("a 200 without a transcript: upstream_unavailable", async () => {
    fake.script({ path: "/v1/audio/transcriptions", body: { nothing: true } });
    expect((await failure(execute({ contentBase64: B64 }, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/audio/transcriptions", drop: true });
    expect((await failure(execute({ contentBase64: B64 }, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable", async () => {
    const down = ctx({ connections: conn({ apiBase: "http://127.0.0.1:1/v1" }) });
    expect((await failure(execute({ contentBase64: B64 }, down))).code).toBe("upstream_unavailable");
  });
});
