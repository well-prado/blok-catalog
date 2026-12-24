// The comprehend nodes against the fake Amazon Comprehend: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import detectSentiment from "../nodes/v1/comprehend/detect-sentiment/detect-sentiment";
import detectSentimentContract from "../nodes/v1/comprehend/detect-sentiment/detect-sentiment.contract.json";
import detectEntities from "../nodes/v1/comprehend/detect-entities/detect-entities";
import detectEntitiesContract from "../nodes/v1/comprehend/detect-entities/detect-entities.contract.json";
import redactPii from "../nodes/v1/comprehend/redact-pii/redact-pii";
import redactPiiContract from "../nodes/v1/comprehend/redact-pii/redact-pii.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { region: "us-east-1", accessKeyId: "fake-comprehend-accesskeyid", secretAccessKey: "fake-comprehend-secretaccesskey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { comprehend: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("comprehend/detect-sentiment@1", () => {
  const input = { text: "It never arrived", language: "en" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await detectSentiment(input as any, ctx());
    expect(out).toEqual({ sentiment: "negative", scores: { positive: 0.25, negative: 0.5, neutral: 0.125, mixed: 0.125 } } as any);
    fits(out, detectSentimentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ Text: "It never arrived", LanguageCode: "en" });
    expect(req.headers.get("x-amz-target")).toBe("Comprehend_20171127.DetectSentiment");
  });

  test.each([
    ["ThrottlingException", "rate_limited"],
    ["AccessDeniedException", "forbidden"],
    ["UnrecognizedClientException", "unauthorized"],
    ["ResourceNotFoundException", "not_found"],
  ])("HTTP 400 with %s: %s", async (type, code) => {
    fake.script({ path: "/", status: 400, body: { __type: `com.amazonaws#${type}`, message: "no" } });
    expect((await failure(detectSentiment(input as any, ctx()), detectSentimentContract, conn)).code).toBe(code);
  });
});

describe("comprehend/detect-entities@1", () => {
  const input = { text: "Ada wrote", language: "en" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await detectEntities(input as any, ctx());
    expect(out).toEqual({ entities: [ { type: "PERSON", text: "Ada", score: 0.75 } ] } as any);
    fits(out, detectEntitiesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ Text: "Ada wrote", LanguageCode: "en" });
    expect(req.headers.get("x-amz-target")).toBe("Comprehend_20171127.DetectEntities");
  });
});

describe("comprehend/redact-pii@1", () => {
  const input = { text: "👋 Hi, ada@example.com!", language: "en" };

  test("POST /: what it sends and what it answers", async () => {
    const out = await redactPii(input as any, ctx());
    expect(out).toEqual({ text: "👋 Hi, [EMAIL]!", found: [ { type: "EMAIL", text: "ada@example.com", score: 0.75 } ] } as any);
    fits(out, redactPiiContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ Text: "👋 Hi, ada@example.com!", LanguageCode: "en" });
    expect(req.headers.get("x-amz-target")).toBe("Comprehend_20171127.DetectPiiEntities");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [detectSentiment, { text: "It never arrived", language: "en" }, detectSentimentContract, "/"],
  [detectEntities, { text: "Ada wrote", language: "en" }, detectEntitiesContract, "/"],
  [redactPii, { text: "👋 Hi, ada@example.com!", language: "en" }, redactPiiContract, "/"],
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
    const e: any = await run(input, ctx({ connections: { comprehend: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
