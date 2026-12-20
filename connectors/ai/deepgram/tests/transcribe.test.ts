// deepgram/transcribe@1 against the fake /v1/listen: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_DURATION, FAKE_KEY, FAKE_TRANSCRIPT, MISSING_URL, startFakeDeepgram } from "../fake/server";
import contract from "../nodes/v1/deepgram/transcribe/transcribe.contract.json";
import execute from "../nodes/v1/deepgram/transcribe/transcribe";

const fake = startFakeDeepgram();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const AUDIO = "OggS-fake-voice-note"; // ASCII bytes, so the fake's recorded text body is the audio itself
const B64 = Buffer.from(AUDIO).toString("base64");

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:transcribe",
  attempt: 1,
  stepStarts: 1,
  connections: { deepgram: { apiKey: FAKE_KEY, apiBase: fake.url } },
  ...over,
});

// The thrown error, checked for a declared code and for never carrying the key.
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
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

test("sends the audio bytes with their type and the key in the header, and answers text, segments and duration", async () => {
  const out = await execute({ contentBase64: B64, contentType: "audio/ogg" }, ctx());
  expect(out).toEqual({
    text: FAKE_TRANSCRIPT,
    segments: [
      { start: 0.08, end: 1.6, text: "Olá," },
      { start: 1.7, end: 3.3, text: "quero remarcar minha consulta." },
    ],
    durationSeconds: FAKE_DURATION,
  });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: "/v1/listen", body: AUDIO });
  expect(req.headers.get("authorization")).toBe(`Token ${FAKE_KEY}`);
  expect(req.headers.get("content-type")).toBe("audio/ogg");
  expect(Object.fromEntries(req.query)).toEqual({ model: "nova-3", smart_format: "true", utterances: "true" });
});

test("audioBase64 (the interface's name) is the same as contentBase64; no contentType sends audio/*", async () => {
  expect(await execute({ audioBase64: B64 }, ctx())).toMatchObject({ text: FAKE_TRANSCRIPT });
  expect(fake.requests[0]!.body).toBe(AUDIO);
  expect(fake.requests[0]!.headers.get("content-type")).toBe("audio/*");
});

test("a url is sent as JSON for Deepgram to fetch", async () => {
  const url = "https://media.example.com/note.ogg";
  expect(await execute({ url }, ctx())).toMatchObject({ text: FAKE_TRANSCRIPT });
  expect(fake.requests[0]!.body).toEqual({ url });
  expect(fake.requests[0]!.headers.get("content-type")).toBe("application/json");
});

test("model, language, diarize and smartFormat reach the query; diarized segments carry the speaker", async () => {
  const out = await execute(
    { contentBase64: B64, model: "nova-2", language: "pt-BR", diarize: true, smartFormat: false },
    ctx(),
  );
  expect(Object.fromEntries(fake.requests[0]!.query)).toEqual({
    model: "nova-2",
    language: "pt-BR",
    diarize: "true",
    smart_format: "false",
    utterances: "true",
  });
  expect(out.segments).toEqual([
    { start: 0.08, end: 1.6, text: "Olá,", speaker: 0 },
    { start: 1.7, end: 3.3, text: "quero remarcar minha consulta.", speaker: 1 },
  ]);
  fitsContract(out);
});

test("an answer without utterances has no segments", async () => {
  fake.script({
    path: "/v1/listen",
    body: { metadata: { duration: 1.5 }, results: { channels: [{ alternatives: [{ transcript: "" }] }] } },
  });
  const out = await execute({ contentBase64: B64 }, ctx());
  expect(out).toEqual({ text: "", durationSeconds: 1.5 });
  fitsContract(out);
});

test("outside a run (stepStarts null) it transcribes", async () => {
  expect(await execute({ contentBase64: B64 }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ text: FAKE_TRANSCRIPT });
});

describe("refused before any request", () => {
  const nothingSent = async (input: any, c = ctx()) => {
    const e = await failure(execute(input, c));
    expect(fake.requests).toHaveLength(0);
    return e;
  };

  test("no audio: invalid_input", async () => {
    expect((await nothingSent({})).code).toBe("invalid_input");
  });

  test("both bytes and a url: invalid_input", async () => {
    expect((await nothingSent({ contentBase64: B64, url: "https://x.example/a.ogg" })).code).toBe("invalid_input");
  });

  test("contentBase64 and audioBase64 together: invalid_input", async () => {
    expect((await nothingSent({ contentBase64: B64, audioBase64: B64 })).code).toBe("invalid_input");
  });

  test("not base64: invalid_input", async () => {
    expect((await nothingSent({ contentBase64: "not base64!" })).code).toBe("invalid_input");
  });

  test("more than 5 MB of audio: invalid_input", async () => {
    const big = Buffer.alloc(5 * 1024 * 1024 + 1, 1).toString("base64");
    const e = await nothingSent({ contentBase64: big });
    expect(e).toMatchObject({ code: "invalid_input" });
    expect(e.message).toContain("5 MB");
  });

  test("no apiKey in the connection: unauthorized", async () => {
    expect((await nothingSent({ contentBase64: B64 }, ctx({ connections: { deepgram: { apiBase: fake.url } } }))).code).toBe(
      "unauthorized",
    );
  });
});

describe("errors", () => {
  const scripted = async (status: number, err_code: string, err_msg: string) => {
    fake.script({ path: "/v1/listen", status, body: { err_code, err_msg, request_id: "r1" } });
    return failure(execute({ contentBase64: B64 }, ctx()));
  };

  test("a wrong key: unauthorized, and the message does not carry it", async () => {
    const wrong = { deepgram: { apiKey: "dg-wrong-key-999", apiBase: fake.url } };
    const e = await failure(execute({ contentBase64: B64 }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "Deepgram: Invalid credentials. (INVALID_AUTH)" });
    expect(e.message).not.toContain("wrong-key");
  });

  test("a url Deepgram cannot fetch: invalid_input, in Deepgram's words", async () => {
    const e = await failure(execute({ url: MISSING_URL }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("Could not fetch the remote media");
  });

  test("402: quota_exceeded", async () => {
    expect((await scripted(402, "ASR_PAYMENT_REQUIRED", "Project does not have enough credits")).code).toBe("quota_exceeded");
  });

  test("403: forbidden", async () => {
    expect((await scripted(403, "FORBIDDEN", "No access to model")).code).toBe("forbidden");
  });

  test("404: not_found", async () => {
    expect((await scripted(404, "PROJECT_NOT_FOUND", "Project not found")).code).toBe("not_found");
  });

  test("413: invalid_input", async () => {
    expect((await scripted(413, "PAYLOAD_TOO_LARGE", "Payload too large")).code).toBe("invalid_input");
  });

  test("429: rate_limited", async () => {
    expect((await scripted(429, "TOO_MANY_REQUESTS", "Too many requests")).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    expect((await scripted(503, "SERVICE_UNAVAILABLE", "Overloaded")).code).toBe("upstream_unavailable");
  });

  test("a 200 that is not a transcript: upstream_unavailable", async () => {
    fake.script({ path: "/v1/listen", body: { unexpected: true } });
    expect((await failure(execute({ contentBase64: B64 }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/listen", drop: true });
    expect((await failure(execute({ contentBase64: B64 }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { deepgram: { apiKey: FAKE_KEY, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute({ contentBase64: B64 }, ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });

  test("every declared error is retryable exactly when it means nothing changed and may pass", () => {
    expect(contract.retryable.sort()).toEqual(["rate_limited", "timeout", "upstream_unavailable"]);
  });
});
