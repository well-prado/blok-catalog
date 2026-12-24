// The exa nodes against the fake Exa: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import search from "../nodes/v1/exa/search/search";
import searchContract from "../nodes/v1/exa/search/search.contract.json";
import getContents from "../nodes/v1/exa/get-contents/get-contents";
import getContentsContract from "../nodes/v1/exa/get-contents/get-contents.contract.json";
import answer from "../nodes/v1/exa/answer/answer";
import answerContract from "../nodes/v1/exa/answer/answer.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-exa-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { exa: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("exa/search@1", () => {
  const input = { query: "how BLOK runs a workflow", limit: 3, text: true, maxCharacters: 500, summary: "what it is" };

  test("POST /search: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ results: [ { title: "Hi", url: "https://example.com", publishedAt: "2026-01-01T00:00:00Z", author: null, text: "Body", highlights: [ "Bo" ], summary: "Short" } ] } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/search");
    expect(req.body).toEqual({ query: "how BLOK runs a workflow", numResults: 3, contents: { text: { maxCharacters: 500 }, summary: { query: "what it is" } } });
  });
});

describe("exa/get-contents@1", () => {
  const input = { urls: [ "https://example.com", "https://nope" ], maxAgeHours: 0 };

  test("POST /contents: what it sends and what it answers", async () => {
    const out = await getContents(input as any, ctx());
    expect(out).toEqual({ pages: [ { title: "Hi", url: "https://example.com", publishedAt: "2026-01-01T00:00:00Z", author: null, text: "Body", highlights: [ "Bo" ], summary: "Short" } ], failed: [ { url: "https://nope", error: "CRAWL_NOT_FOUND" } ] } as any);
    fits(out, getContentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contents");
    expect(req.body).toEqual({ urls: [ "https://example.com", "https://nope" ], text: true, maxAgeHours: 0 });
  });
});

describe("exa/answer@1", () => {
  const input = { question: "What is the capital of Brazil?" };

  test("POST /answer: what it sends and what it answers", async () => {
    const out = await answer(input as any, ctx());
    expect(out).toEqual({ answer: "Brasília", sources: [ { title: "Hi", url: "https://example.com" } ] } as any);
    fits(out, answerContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/answer");
    expect(req.body).toEqual({ query: "What is the capital of Brazil?" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [search, { query: "how BLOK runs a workflow", limit: 3, text: true, maxCharacters: 500, summary: "what it is" }, searchContract, "/search"],
  [getContents, { urls: [ "https://example.com", "https://nope" ], maxAgeHours: 0 }, getContentsContract, "/contents"],
  [answer, { question: "What is the capital of Brazil?" }, answerContract, "/answer"],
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
    const e: any = await run(input, ctx({ connections: { exa: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
