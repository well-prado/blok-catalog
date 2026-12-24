// The transcribe nodes against the fake Amazon Transcribe: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import startTranscription from "../nodes/v1/transcribe/start-transcription/start-transcription";
import startTranscriptionContract from "../nodes/v1/transcribe/start-transcription/start-transcription.contract.json";
import getTranscription from "../nodes/v1/transcribe/get-transcription/get-transcription";
import getTranscriptionContract from "../nodes/v1/transcribe/get-transcription/get-transcription.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { region: "us-east-1", accessKeyId: "fake-transcribe-accesskeyid", secretAccessKey: "fake-transcribe-secretaccesskey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { transcribe: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("transcribe/start-transcription@1", () => {
  const input = { name: "call-1", mediaUri: "s3://calls/1.mp3", language: "pt-BR" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await startTranscription(input as any, ctx());
    expect(out).toEqual({ name: "call-1", state: "in_progress" } as any);
    fits(out, startTranscriptionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ TranscriptionJobName: "call-1", Media: { MediaFileUri: "s3://calls/1.mp3" }, LanguageCode: "pt-BR" });
    expect(req.headers.get("x-amz-target")).toBe("Transcribe.StartTranscriptionJob");
  });

  test.each([
    ["ThrottlingException", "rate_limited"],
    ["AccessDeniedException", "forbidden"],
    ["UnrecognizedClientException", "unauthorized"],
    ["ResourceNotFoundException", "not_found"],
  ])("HTTP 400 with %s: %s", async (type, code) => {
    fake.script({ path: "/", status: 400, body: { __type: `com.amazonaws#${type}`, message: "no" } });
    expect((await failure(startTranscription(input as any, ctx()), startTranscriptionContract, conn)).code).toBe(code);
  });

  test("a name that was used: conflict", async () => {
    fake.script({ path: "/", status: 400, body: { __type: "com.amazonaws.transcribe#ConflictException", Message: "The requested job name already exists." } });
    expect((await failure(startTranscription(input as any, ctx()), startTranscriptionContract, conn)).code).toBe("conflict");
  });
});

describe("transcribe/get-transcription@1", () => {
  const input = { name: "call-1" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await getTranscription(input as any, ctx());
    expect(out).toEqual({ state: "completed", language: "pt-BR", transcriptUrl: "https://s3.us-east-1.amazonaws.com/x/call-1.json?X-Amz-Signature=x", subtitleUrls: [], failure: null } as any);
    fits(out, getTranscriptionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ TranscriptionJobName: "call-1" });
    expect(req.headers.get("x-amz-target")).toBe("Transcribe.GetTranscriptionJob");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [startTranscription, { name: "call-1", mediaUri: "s3://calls/1.mp3", language: "pt-BR" }, startTranscriptionContract, "/"],
  [getTranscription, { name: "call-1" }, getTranscriptionContract, "/"],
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
    const e: any = await run(input, ctx({ connections: { transcribe: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
