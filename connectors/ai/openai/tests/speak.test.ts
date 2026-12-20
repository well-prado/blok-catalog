// openai/speak@1 against the fake OpenAI API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BUSY_MODEL, FAKE_KEY, UNKNOWN_MODEL, fakeAudio, startFakeOpenAI } from "../fake/server";
import contract from "../nodes/v1/openai/speak/speak.contract.json";
import execute from "../nodes/v1/openai/speak/speak";

const fake = startFakeOpenAI();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ openai: { apiKey: FAKE_KEY, apiBase: `${fake.url}/v1`, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:say", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const decoded = (b64: string) => Buffer.from(b64, "base64").toString();

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe(contract.retryable.includes(e.code));
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("sends the text with gpt-4o-mini-tts and mp3, and answers the audio, its type and the characters", async () => {
  const out = await execute({ text: "Sua consulta foi remarcada.", voice: "coral" }, ctx());
  expect(out).toEqual({ contentBase64: Buffer.from(fakeAudio("mp3", "coral", "Sua consulta foi remarcada.")).toString("base64"), contentType: "audio/mpeg", characters: 27 });
  expect(Object.keys(out).sort()).toEqual(Object.keys(contract.output.properties).sort());
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: "/v1/audio/speech", body: { model: "gpt-4o-mini-tts", input: "Sua consulta foi remarcada.", voice: "coral", response_format: "mp3" } });
  expect(req.body).not.toHaveProperty("instructions");
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
});

test("opus is audio/ogg; instructions, speed and model are passed on", async () => {
  const out = await execute({ text: "Oi", voice: "marin", format: "opus", instructions: "calm", speed: 1.2, model: "tts-1-hd" }, ctx());
  expect(out.contentType).toBe("audio/ogg");
  expect(decoded(out.contentBase64)).toBe(fakeAudio("opus", "marin", "Oi"));
  expect(fake.requests[0]!.body).toMatchObject({ model: "tts-1-hd", response_format: "opus", instructions: "calm", speed: 1.2 });
});

test("a custom voice id is sent as {id}", async () => {
  await execute({ text: "Oi", voice: "voice_1234" }, ctx());
  expect(fake.requests[0]!.body.voice).toEqual({ id: "voice_1234" });
});

describe("refused before any request", () => {
  const nothingSent = async (input: any, c = ctx()) => {
    const e = await failure(execute(input, c));
    expect(fake.requests).toHaveLength(0);
    return e;
  };
  test("a voice that is not a name or an id: invalid_input", async () => expect((await nothingSent({ text: "Oi", voice: "a/b" })).code).toBe("invalid_input"));
  test("a format OpenAI does not make: invalid_input", async () => expect((await nothingSent({ text: "Oi", voice: "coral", format: "ogg" })).code).toBe("invalid_input"));
  test("over 4096 characters: invalid_input", async () => expect((await nothingSent({ text: "a".repeat(4097), voice: "coral" })).code).toBe("invalid_input"));
  test("no apiKey: unauthorized", async () =>
    expect((await nothingSent({ text: "Oi", voice: "coral" }, ctx({ connections: conn({ apiKey: undefined }) }))).code).toBe("unauthorized"));
});

describe("errors", () => {
  const scripted = async (status: number, type: string, code: string | null = null) => {
    fake.script({ path: "/v1/audio/speech", status, body: { error: { message: "said by OpenAI", type, param: null, code } } });
    return failure(execute({ text: "Oi", voice: "coral" }, ctx()));
  };
  test("a voice OpenAI does not have: invalid_input, in its words", async () => {
    const e = await failure(execute({ text: "Oi", voice: "nobody" }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("Invalid value for 'voice'");
  });
  test("audio over 5 MB: invalid_input, reading stops", async () => {
    fake.script({ path: "/v1/audio/speech", body: "x".repeat(5 * 1024 * 1024 + 10) });
    const e = await failure(execute({ text: "Oi", voice: "coral" }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("5 MB");
  });
  test("a wrong key: unauthorized", async () =>
    expect((await failure(execute({ text: "Oi", voice: "coral" }, ctx({ connections: conn({ apiKey: "sk-wrong" }) })))).code).toBe("unauthorized"));
  test("403: forbidden", async () => expect((await scripted(403, "invalid_request_error")).code).toBe("forbidden"));
  test("an unknown model: not_found", async () => expect((await failure(execute({ text: "Oi", voice: "coral", model: UNKNOWN_MODEL }, ctx()))).code).toBe("not_found"));
  test("409: conflict", async () => expect((await scripted(409, "invalid_request_error")).code).toBe("conflict"));
  test("429 quota: quota_exceeded", async () => expect((await scripted(429, "insufficient_quota", "insufficient_quota")).code).toBe("quota_exceeded"));
  test("429: rate_limited", async () => expect((await failure(execute({ text: "Oi", voice: "coral", model: BUSY_MODEL }, ctx()))).code).toBe("rate_limited"));
  test("a 5xx: upstream_unavailable", async () => expect((await scripted(503, "server_error")).code).toBe("upstream_unavailable"));
  test("a 200 with no audio: upstream_unavailable", async () => {
    fake.script({ path: "/v1/audio/speech", status: 200 });
    expect((await failure(execute({ text: "Oi", voice: "coral" }, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/audio/speech", drop: true });
    expect((await failure(execute({ text: "Oi", voice: "coral" }, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable", async () => {
    const down = ctx({ connections: conn({ apiBase: "http://127.0.0.1:1/v1" }) });
    expect((await failure(execute({ text: "Oi", voice: "coral" }, down))).code).toBe("upstream_unavailable");
  });
});
