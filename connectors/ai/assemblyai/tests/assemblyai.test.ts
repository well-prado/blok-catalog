// The assemblyai nodes against the fake AssemblyAI: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import uploadFile from "../nodes/v1/assemblyai/upload-file/upload-file";
import uploadFileContract from "../nodes/v1/assemblyai/upload-file/upload-file.contract.json";
import startTranscription from "../nodes/v1/assemblyai/start-transcription/start-transcription";
import startTranscriptionContract from "../nodes/v1/assemblyai/start-transcription/start-transcription.contract.json";
import getTranscript from "../nodes/v1/assemblyai/get-transcript/get-transcript";
import getTranscriptContract from "../nodes/v1/assemblyai/get-transcript/get-transcript.contract.json";
import getSubtitles from "../nodes/v1/assemblyai/get-subtitles/get-subtitles";
import getSubtitlesContract from "../nodes/v1/assemblyai/get-subtitles/get-subtitles.contract.json";
import deleteTranscript from "../nodes/v1/assemblyai/delete-transcript/delete-transcript";
import deleteTranscriptContract from "../nodes/v1/assemblyai/delete-transcript/delete-transcript.contract.json";
import verifyWebhook from "../nodes/v1/assemblyai/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/assemblyai/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-assemblyai-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { assemblyai: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("assemblyai/upload-file@1", () => {
  const input = { contentBase64: "b2k=" };

  test("POST /v2/upload: what it sends and what it answers", async () => {
    const out = await uploadFile(input as any, ctx());
    expect(out).toEqual({ audioUrl: "https://cdn.assemblyai.com/upload/u1" } as any);
    fits(out, uploadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/upload");
    expect(req.headers.get("content-type")).toBe("application/octet-stream");
  });
});

describe("assemblyai/start-transcription@1", () => {
  const input = { audioUrl: "https://example.com/a.mp3", language: "pt", speakersExpected: 2, webhookUrl: "https://app.example.com/assemblyai" };

  test("POST /v2/transcript: what it sends and what it answers", async () => {
    const out = await startTranscription(input as any, ctx({ connections: { assemblyai: { ...conn, ...{ webhookSecret: "fake-hook-secret" }, apiBase: fake.url } } }));
    expect(out).toEqual({ status: "started", transcriptId: "t1" } as any);
    fits(out, startTranscriptionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/transcript");
    expect(req.body).toEqual({ audio_url: "https://example.com/a.mp3", language_code: "pt", speaker_labels: true, speakers_expected: 2, webhook_url: "https://app.example.com/assemblyai", webhook_auth_header_name: "X-Webhook-Secret", webhook_auth_header_value: "fake-hook-secret" });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startTranscription(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startTranscriptionContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("assemblyai/get-transcript@1", () => {
  const input = { transcriptId: "t1" };

  test("GET /v2/transcript/t1: what it sends and what it answers", async () => {
    const out = await getTranscript(input as any, ctx());
    expect(out).toEqual({ state: "succeeded", text: "Olá, tudo bem? Tudo.", language: "pt", seconds: 4, confidence: 0.98, utterances: [ { speaker: "A", text: "Olá, tudo bem?", start: 80, end: 1500 }, { speaker: "B", text: "Tudo.", start: 1700, end: 2400 } ], error: null } as any);
    fits(out, getTranscriptContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/transcript/t1");
  });

  test("one still running, and one that failed", async () => {
    const empty = { text: null, language: null, seconds: null, confidence: null, utterances: [] };
    fake.script({ path: "/v2/transcript/t1", body: { id: "t1", status: "processing", text: null } }, { path: "/v2/transcript/t1", body: { id: "t1", status: "error", error: "Download error" } });
    expect(await getTranscript(input, ctx())).toEqual({ ...empty, state: "running", error: null });
    expect(await getTranscript(input, ctx())).toEqual({ ...empty, state: "failed", error: "Download error" });
  });
});

describe("assemblyai/get-subtitles@1", () => {
  const input = { transcriptId: "t1", format: "srt", charsPerCaption: 32 };

  test("GET /v2/transcript/t1/srt: what it sends and what it answers", async () => {
    const out = await getSubtitles(input as any, ctx());
    expect(out).toEqual({ subtitles: "1\n00:00:00,080 --> 00:00:01,500\nOlá, tudo bem?\n" } as any);
    fits(out, getSubtitlesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/transcript/t1/srt");
    expect(Object.fromEntries(req.query)).toEqual({ chars_per_caption: "32" });
  });
});

describe("assemblyai/delete-transcript@1", () => {
  const input = { transcriptId: "t1" };

  test("DELETE /v2/transcript/t1: what it sends and what it answers", async () => {
    const out = await deleteTranscript(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteTranscriptContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/v2/transcript/t1");
  });
});

describe("assemblyai/verify-webhook@1", () => {
  const hookCtx = ctx({ connections: { assemblyai: { webhookSecret: "fake-hook-secret" } } });

  test("the right secret, a wrong one, and a body that is none of theirs", async () => {
    expect(await verifyWebhook({ secret: "fake-hook-secret", body: '{"transcript_id":"t1","status":"error"}' }, hookCtx)).toEqual({ transcriptId: "t1", state: "failed" });
    for (const [secret, body, code] of [["fake-hook-secreT", "{}", "invalid_signature"], ["", "{}", "invalid_signature"], ["fake-hook-secret", "{}", "invalid_input"], ["fake-hook-secret", "null", "invalid_input"]] as const)
      expect((await failure(verifyWebhook({ secret, body }, hookCtx), verifyWebhookContract, conn)).code).toBe(code);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [uploadFile, { contentBase64: "b2k=" }, uploadFileContract, "/v2/upload"],
  [startTranscription, { audioUrl: "https://example.com/a.mp3", language: "pt", speakersExpected: 2, webhookUrl: "https://app.example.com/assemblyai" }, startTranscriptionContract, "/v2/transcript"],
  [getTranscript, { transcriptId: "t1" }, getTranscriptContract, "/v2/transcript/t1"],
  [getSubtitles, { transcriptId: "t1", format: "srt", charsPerCaption: 32 }, getSubtitlesContract, "/v2/transcript/t1/srt"],
  [deleteTranscript, { transcriptId: "t1" }, deleteTranscriptContract, "/v2/transcript/t1"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { assemblyai: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
