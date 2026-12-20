// elevenlabs/speak@1 against the fake text-to-speech API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BIG_TEXT, FAKE_KEY, FAKE_VOICE, QUOTA_TEXT, UNKNOWN_VOICE, audioFor, startFakeElevenLabs } from "../fake/server";
import contract from "../nodes/v1/elevenlabs/speak/speak.contract.json";
import execute from "../nodes/v1/elevenlabs/speak/speak";

const fake = startFakeElevenLabs();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:speak",
  attempt: 1,
  stepStarts: 1,
  connections: { elevenlabs: { apiKey: FAKE_KEY, apiBase: fake.url } },
  ...over,
});
const say = (text = "Sua consulta foi remarcada.", over: Record<string, unknown> = {}) => ({ text, voice: FAKE_VOICE, ...over });
const decoded = (b64: string) => Buffer.from(b64, "base64").toString();

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("asks for the default model and format with the key in xi-api-key, and answers the audio as base64", async () => {
  const text = "Sua consulta foi remarcada.";
  const out = await execute(say(text), ctx());
  expect(out).toEqual({
    contentBase64: Buffer.from(audioFor(text, "mp3_44100_128")).toString("base64"),
    contentType: "audio/mpeg",
    characters: text.length,
  });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: `/v1/text-to-speech/${FAKE_VOICE}`, body: { text, model_id: "eleven_multilingual_v2" } });
  expect(Object.fromEntries(req.query)).toEqual({ output_format: "mp3_44100_128" });
  expect(req.headers.get("xi-api-key")).toBe(FAKE_KEY);
});

test("model, outputFormat, languageCode and voiceSettings reach ElevenLabs in its names", async () => {
  const out = await execute(
    say("Oi", {
      model: "eleven_flash_v2_5",
      outputFormat: "opus_48000_64",
      languageCode: "pt",
      voiceSettings: { stability: 0.4, similarityBoost: 0.8, style: 0.1, speed: 1.1, useSpeakerBoost: false },
    }),
    ctx(),
  );
  expect(out).toMatchObject({ contentType: "audio/ogg", characters: 2 });
  expect(decoded(out.contentBase64)).toBe(audioFor("Oi", "opus_48000_64"));
  const req = fake.requests[0]!;
  expect(req.query.get("output_format")).toBe("opus_48000_64");
  expect(req.body).toEqual({
    text: "Oi",
    model_id: "eleven_flash_v2_5",
    language_code: "pt",
    voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.1, speed: 1.1, use_speaker_boost: false },
  });
});

test("a response without an audio content-type is typed from outputFormat", async () => {
  expect((await execute(say("Oi", { outputFormat: "wav_44100" }), ctx())).contentType).toBe("audio/wav");
  expect((await execute(say("Oi", { outputFormat: "pcm_16000" }), ctx())).contentType).toBe("audio/pcm");
  expect((await execute(say("Oi", { outputFormat: "ulaw_8000" }), ctx())).contentType).toBe("audio/basic");
});

test("outside a run (stepStarts null) it speaks", async () => {
  expect(await execute(say(), ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ contentType: "audio/mpeg" });
});

describe("refused before any request", () => {
  test("no apiKey in the connection: unauthorized", async () => {
    const e = await failure(execute(say(), ctx({ connections: { elevenlabs: { apiBase: fake.url } } })));
    expect(e.code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("empty text or a voice that is not an id: invalid_input", async () => {
    expect((await failure(execute(say(""), ctx()))).code).toBe("invalid_input");
    expect((await failure(execute(say("Oi", { voice: "../../v1/user" }), ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors", () => {
  test("audio over 5 MB: invalid_input, and no audio comes back", async () => {
    const e = await failure(execute(say(BIG_TEXT), ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("5 MB");
  });

  test("a wrong key: unauthorized, and the message does not carry it", async () => {
    const wrong = { elevenlabs: { apiKey: "el-wrong-key-999", apiBase: fake.url } };
    const e = await failure(execute(say(), ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "ElevenLabs: Invalid API key (invalid_api_key)" });
    expect(e.message).not.toContain("wrong-key");
  });

  test("an unknown voice: not_found, in ElevenLabs' words", async () => {
    const e = await failure(execute(say("Oi", { voice: UNKNOWN_VOICE }), ctx()));
    expect(e.code).toBe("not_found");
    expect(e.message).toContain("voice_not_found");
  });

  test("out of characters (ElevenLabs' 401 quota_exceeded): quota_exceeded", async () => {
    expect((await failure(execute(say(QUOTA_TEXT), ctx()))).code).toBe("quota_exceeded");
  });

  test("402: quota_exceeded", async () => {
    fake.script({ path: "/v1/text-to-speech/*", status: 402, body: { detail: { status: "payment_required", message: "Upgrade" } } });
    expect((await failure(execute(say(), ctx()))).code).toBe("quota_exceeded");
  });

  test("403: forbidden", async () => {
    fake.script({ path: "/v1/text-to-speech/*", status: 403, body: { detail: { status: "missing_permissions", message: "No TTS" } } });
    expect((await failure(execute(say(), ctx()))).code).toBe("forbidden");
  });

  test("422 (a validation list): invalid_input, naming the field", async () => {
    fake.script({
      path: "/v1/text-to-speech/*",
      status: 422,
      body: { detail: [{ loc: ["body", "model_id"], msg: "unknown model", type: "value_error" }] },
    });
    const e = await failure(execute(say(), ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("body.model_id: unknown model");
  });

  test("429: rate_limited", async () => {
    fake.script({
      path: "/v1/text-to-speech/*",
      status: 429,
      body: { detail: { status: "too_many_concurrent_requests", message: "Too many concurrent requests" } },
    });
    expect((await failure(execute(say(), ctx()))).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/v1/text-to-speech/*", status: 500 });
    expect((await failure(execute(say(), ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/text-to-speech/*", drop: true });
    expect((await failure(execute(say(), ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { elevenlabs: { apiKey: FAKE_KEY, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute(say(), ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });
});
