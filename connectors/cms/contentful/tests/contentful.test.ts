// The contentful nodes against the fake Content Delivery API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { SPACE, TOKEN, startFakeContentful } from "../fake/server";
import entriesContract from "../nodes/v1/contentful/get-entries/get-entries.contract.json";
import entryContract from "../nodes/v1/contentful/get-entry/get-entry.contract.json";
import getEntries from "../nodes/v1/contentful/get-entries/get-entries";
import getEntry from "../nodes/v1/contentful/get-entry/get-entry";

const fake = startFakeContentful();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ contentful: { spaceId: SPACE, accessToken: TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:cms", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(contract: { errors: string[] }, p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(TOKEN);
  return e as Error & { code: string };
}

function fitsContract(schema: any, out: any) {
  for (const k of Object.keys(out)) expect(Object.keys(schema.properties)).toContain(k);
  for (const k of schema.required) expect(out).toHaveProperty(k);
}

const POST1 = {
  id: "post1",
  contentType: "blogPost",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-02-01T00:00:00.000Z",
  locale: "en-US",
  revision: 3,
  tags: ["news"],
  fields: { title: "Hello", slug: "hello", author: { sys: { type: "Link", linkType: "Entry", id: "author1" } }, hero: { sys: { type: "Link", linkType: "Asset", id: "img1" } } },
};
const HERO = { id: "img1", title: "Hero", url: "https://images.ctfassets.net/fakespace/img1/hero.png", fileName: "hero.png", mimeType: "image/png", size: 1234, width: 800, height: 600, locale: "en-US" };

test("both read only; rate_limited, upstream_unavailable and timeout are retryable", () => {
  for (const c of [entriesContract, entryContract]) {
    expect(c.effects).toEqual([]);
    expect(c.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  }
});

describe("contentful/get-entries@1", () => {
  test("GET .../environments/master/entries with content_type, limit 100 and the bearer token; entries shaped, includes resolved", async () => {
    const out = await getEntries({ contentType: "blogPost", order: "fields.title" }, ctx());
    expect(out.total).toBe(2);
    expect(out.items.map((i) => i.id)).toEqual(["post2", "post1"]);
    expect(out.items[1]).toEqual(POST1);
    expect(out.includes).toEqual({
      entries: [{ id: "author1", contentType: "author", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z", locale: "en-US", revision: 3, tags: [], fields: { name: "Ada" } }],
      assets: [HERO],
    });
    fitsContract(entriesContract.output, out);
    const req = fake.requests[0]!;
    expect(req.path).toBe(`/spaces/${SPACE}/environments/master/entries`);
    expect(Object.fromEntries(req.query)).toEqual({ content_type: "blogPost", limit: "100", order: "fields.title" });
    expect(req.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  test("query filters, skip, locale, include and the connection's environment go through", async () => {
    const out = await getEntries(
      { contentType: "blogPost", query: { "fields.slug": "hello" }, limit: 5, skip: 0, locale: "pt-BR", include: 0 },
      ctx({ connections: conn({ environment: "staging" }) }),
    );
    expect(out.items.map((i) => [i.id, i.locale])).toEqual([["post1", "pt-BR"]]);
    expect(out.includes).toBeUndefined();
    const req = fake.requests[0]!;
    expect(req.path).toBe(`/spaces/${SPACE}/environments/staging/entries`);
    expect(Object.fromEntries(req.query)).toEqual({ "fields.slug": "hello", content_type: "blogPost", limit: "5", locale: "pt-BR", include: "0" });
  });

  test("no match: total 0 and no items", async () => {
    expect(await getEntries({ contentType: "blogPost", query: { "fields.slug": "nope" } }, ctx())).toEqual({ total: 0, skip: 0, limit: 100, items: [] });
  });

  test("a query setting a reserved parameter, a nested value, or fields.* without contentType: invalid_input, nothing sent", async () => {
    expect((await failure(entriesContract, getEntries({ query: { access_token: "x" } }, ctx()))).code).toBe("invalid_input");
    expect((await failure(entriesContract, getEntries({ contentType: "a", query: { x: { y: 1 } as any } }, ctx()))).code).toBe("invalid_input");
    expect((await failure(entriesContract, getEntries({ query: { "fields.slug": "a" } }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a query Contentful refuses (400 InvalidQuery): invalid_input in its words", async () => {
    fake.script({ path: "/spaces/*/environments/*/entries", status: 400, body: { sys: { type: "Error", id: "InvalidQuery" }, message: "The query you sent was invalid." } });
    const e = await failure(entriesContract, getEntries({ contentType: "blogPost", order: "fields.body" }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "InvalidQuery: The query you sent was invalid." });
  });

  test("an unknown space or environment: not_found", async () => {
    expect((await failure(entriesContract, getEntries({ contentType: "blogPost" }, ctx({ connections: conn({ environment: "nope" }) })))).code).toBe("not_found");
  });
});

describe("contentful/get-entry@1", () => {
  test("asks the collection for sys.id with include 2: the entry and what it links to", async () => {
    const out = await getEntry({ entryId: "post1" }, ctx());
    expect(out.entry).toEqual(POST1);
    expect(out.includes.assets).toEqual([HERO]);
    expect(out.includes.entries.map((e) => e.id)).toEqual(["author1"]);
    fitsContract(entryContract.output, out);
    expect(Object.fromEntries(fake.requests[0]!.query)).toEqual({ "sys.id": "post1", limit: "1", include: "2" });
  });

  test("an entry that links nothing: empty includes", async () => {
    expect(await getEntry({ entryId: "post2", locale: "en-US" }, ctx())).toMatchObject({ entry: { id: "post2" }, includes: { entries: [], assets: [] } });
    expect(fake.requests[0]!.query.get("locale")).toBe("en-US");
  });

  test("an id with no entry: not_found", async () => {
    expect((await failure(entryContract, getEntry({ entryId: "ghost" }, ctx()))).code).toBe("not_found");
  });

  test("an id that is not a Contentful id: invalid_input, nothing sent", async () => {
    expect((await failure(entryContract, getEntry({ entryId: "a&b=c" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["get-entries", entriesContract, (c: any) => getEntries({ contentType: "blogPost" }, c)],
    ["get-entry", entryContract, (c: any) => getEntry({ entryId: "post1" }, c)],
  ] as const;
  for (const [name, contract, call] of calls) {
    describe(name, () => {
      test("no accessToken or spaceId: unauthorized, nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ accessToken: undefined }) })))).code).toBe("unauthorized");
        expect((await failure(contract, call(ctx({ connections: conn({ spaceId: undefined }) })))).code).toBe("unauthorized");
        expect((await failure(contract, call(ctx({ connections: conn({ spaceId: "../x" }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("a wrong token (401 AccessTokenInvalid): unauthorized, without the token", async () => {
        const e = await failure(contract, call(ctx({ connections: conn({ accessToken: "wrong-token-123" }) })));
        expect(e.code).toBe("unauthorized");
        expect(e.message).toStartWith("AccessTokenInvalid: ");
      });
      for (const [status, id, code] of [[403, "AccessDenied", "forbidden"], [429, "RateLimitExceeded", "rate_limited"], [503, "ServerError", "upstream_unavailable"]] as const)
        test(`${status} ${id}: ${code}`, async () => {
          fake.script({ path: "/spaces/*/environments/*/entries", status, body: { sys: { type: "Error", id }, message: "said" } });
          expect((await failure(contract, call(ctx()))).code).toBe(code);
        });
      test("a dropped connection: upstream_unavailable", async () => {
        fake.script({ path: "/spaces/*/environments/*/entries", drop: true, times: 2 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("no answer in time: timeout", async () => {
        const real = globalThis.fetch;
        globalThis.fetch = (async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        }) as any;
        try {
          expect((await failure(contract, call(ctx()))).code).toBe("timeout");
        } finally {
          globalThis.fetch = real;
        }
      });
    });
  }
});
