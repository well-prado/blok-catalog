// The google-books nodes against the fake Google Books: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchBooks from "../nodes/v1/google-books/search-books/search-books";
import searchBooksContract from "../nodes/v1/google-books/search-books/search-books.contract.json";
import getBook from "../nodes/v1/google-books/get-book/get-book";
import getBookContract from "../nodes/v1/google-books/get-book/get-book.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-google-books-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "google-books": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-books/search-books@1", () => {
  const input = { query: "isbn:9780141439587" };

  test("GET /volumes: what it sends and what it answers", async () => {
    const out = await searchBooks(input as any, ctx());
    expect(out).toEqual({ books: [ { id: "b1", title: "Emma", subtitle: null, authors: [ "Jane Austen" ], publisher: "Penguin", publishedAt: "2003", description: null, isbn: "9780141439587", pages: 474, categories: [ "Fiction" ], language: "en", thumbnailUrl: "http://books.google.com/x", infoUrl: "http://books.google.com/b1" } ], total: 1 } as any);
    fits(out, searchBooksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/volumes");
    expect(Object.fromEntries(req.query)).toEqual({ q: "isbn:9780141439587", maxResults: "10", key: "fake-google-books-apikey" });
  });
});

describe("google-books/get-book@1", () => {
  const input = { id: "b1" };

  test("GET /volumes/b1: what it sends and what it answers", async () => {
    const out = await getBook(input as any, ctx());
    expect(out).toEqual({ book: { id: "b1", title: "Emma", subtitle: null, authors: [ "Jane Austen" ], publisher: "Penguin", publishedAt: "2003", description: null, isbn: "9780141439587", pages: 474, categories: [ "Fiction" ], language: "en", thumbnailUrl: "http://books.google.com/x", infoUrl: "http://books.google.com/b1" } } as any);
    fits(out, getBookContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/volumes/b1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchBooks, { query: "isbn:9780141439587" }, searchBooksContract, "/volumes"],
  [getBook, { id: "b1" }, getBookContract, "/volumes/b1"],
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

  test("a wrong key, which comes as a 400: unauthorized", async () => {
    fake.script({ path, status: 400, body: { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } }, times: 2 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("unauthorized");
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
    const e: any = await run(input, ctx({ connections: { "google-books": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
