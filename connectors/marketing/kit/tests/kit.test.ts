// The kit nodes against the fake Kit: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertSubscriber from "../nodes/v1/kit/upsert-subscriber/upsert-subscriber";
import upsertSubscriberContract from "../nodes/v1/kit/upsert-subscriber/upsert-subscriber.contract.json";
import tagSubscriber from "../nodes/v1/kit/tag-subscriber/tag-subscriber";
import tagSubscriberContract from "../nodes/v1/kit/tag-subscriber/tag-subscriber.contract.json";
import listTags from "../nodes/v1/kit/list-tags/list-tags";
import listTagsContract from "../nodes/v1/kit/list-tags/list-tags.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-kit-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { kit: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("kit/upsert-subscriber@1", () => {
  const input = { email: "ada@example.com", firstName: "Ada" };

  test("POST /v4/subscribers: what it sends and what it answers", async () => {
    const out = await upsertSubscriber(input as any, ctx());
    expect(out).toEqual({ id: "5", email: "ada@example.com", status: "active" } as any);
    fits(out, upsertSubscriberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v4/subscribers");
    expect(req.body).toEqual({ email_address: "ada@example.com", first_name: "Ada" });
  });
});

describe("kit/tag-subscriber@1", () => {
  const input = { tagId: "3", email: "ada@example.com" };

  test("POST /v4/tags/3/subscribers: what it sends and what it answers", async () => {
    const out = await tagSubscriber(input as any, ctx());
    expect(out).toEqual({ id: "5" } as any);
    fits(out, tagSubscriberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v4/tags/3/subscribers");
    expect(req.body).toEqual({ email_address: "ada@example.com" });
  });
});

describe("kit/list-tags@1", () => {
  const input = {};

  test("GET /v4/tags: what it sends and what it answers", async () => {
    const out = await listTags(input as any, ctx());
    expect(out).toEqual({ tags: [ { id: "3", name: "News" } ], after: "b" } as any);
    fits(out, listTagsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v4/tags");
    expect(Object.fromEntries(req.query)).toEqual({ per_page: "500" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertSubscriber, { email: "ada@example.com", firstName: "Ada" }, upsertSubscriberContract, "/v4/subscribers"],
  [tagSubscriber, { tagId: "3", email: "ada@example.com" }, tagSubscriberContract, "/v4/tags/3/subscribers"],
  [listTags, {}, listTagsContract, "/v4/tags"],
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
    const e: any = await run(input, ctx({ connections: { kit: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
