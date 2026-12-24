// The google-language nodes against the fake Google Cloud Natural Language: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import analyzeSentiment from "../nodes/v1/google-language/analyze-sentiment/analyze-sentiment";
import analyzeSentimentContract from "../nodes/v1/google-language/analyze-sentiment/analyze-sentiment.contract.json";
import analyzeEntities from "../nodes/v1/google-language/analyze-entities/analyze-entities";
import analyzeEntitiesContract from "../nodes/v1/google-language/analyze-entities/analyze-entities.contract.json";
import classifyText from "../nodes/v1/google-language/classify-text/classify-text";
import classifyTextContract from "../nodes/v1/google-language/classify-text/classify-text.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-language-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-language/analyze-sentiment@1", () => {
  const input = { text: "I love it." };

  test("POST /v2/documents:analyzeSentiment: what it sends and what it answers", async () => {
    const out = await analyzeSentiment(input as any, ctx());
    expect(out).toEqual({ score: 0.9, magnitude: 0.9, language: "en", sentences: [ { text: "I love it.", score: 0.9 } ] } as any);
    fits(out, analyzeSentimentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/documents:analyzeSentiment");
    expect(req.body).toEqual({ document: { type: "PLAIN_TEXT", content: "I love it." }, encodingType: "UTF16" });
  });
});

describe("google-language/analyze-entities@1", () => {
  const input = { text: "Ada lives in London.", language: "en" };

  test("POST /v2/documents:analyzeEntities: what it sends and what it answers", async () => {
    const out = await analyzeEntities(input as any, ctx());
    expect(out).toEqual({ entities: [ { name: "London", type: "LOCATION", mentions: 1, wikipediaUrl: "https://en.wikipedia.org/wiki/London" } ], language: "en" } as any);
    fits(out, analyzeEntitiesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/documents:analyzeEntities");
    expect(req.body).toEqual({ document: { type: "PLAIN_TEXT", content: "Ada lives in London.", languageCode: "en" }, encodingType: "UTF16" });
  });
});

describe("google-language/classify-text@1", () => {
  const input = { text: "The team won the match." };

  test("POST /v2/documents:classifyText: what it sends and what it answers", async () => {
    const out = await classifyText(input as any, ctx());
    expect(out).toEqual({ categories: [ { name: "/Sports", confidence: 0.9 } ] } as any);
    fits(out, classifyTextContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/documents:classifyText");
    expect(req.body).toEqual({ document: { type: "PLAIN_TEXT", content: "The team won the match." } });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [analyzeSentiment, { text: "I love it." }, analyzeSentimentContract, "/v2/documents:analyzeSentiment"],
  [analyzeEntities, { text: "Ada lives in London.", language: "en" }, analyzeEntitiesContract, "/v2/documents:analyzeEntities"],
  [classifyText, { text: "The team won the match." }, classifyTextContract, "/v2/documents:classifyText"],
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
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
