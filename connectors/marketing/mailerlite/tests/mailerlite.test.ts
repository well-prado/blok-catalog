// The mailerlite nodes against the fake MailerLite: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertSubscriber from "../nodes/v1/mailerlite/upsert-subscriber/upsert-subscriber";
import upsertSubscriberContract from "../nodes/v1/mailerlite/upsert-subscriber/upsert-subscriber.contract.json";
import getSubscriber from "../nodes/v1/mailerlite/get-subscriber/get-subscriber";
import getSubscriberContract from "../nodes/v1/mailerlite/get-subscriber/get-subscriber.contract.json";
import listGroups from "../nodes/v1/mailerlite/list-groups/list-groups";
import listGroupsContract from "../nodes/v1/mailerlite/list-groups/list-groups.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-mailerlite-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { mailerlite: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("mailerlite/upsert-subscriber@1", () => {
  const input = { email: "ada@example.com", fields: { name: "Ada" }, groups: [ "1" ] };

  test("POST /subscribers: what it sends and what it answers", async () => {
    const out = await upsertSubscriber(input as any, ctx());
    expect(out).toEqual({ id: "31986843064993537", email: "ada@example.com", status: "active" } as any);
    fits(out, upsertSubscriberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/subscribers");
    expect(req.body).toEqual({ email: "ada@example.com", fields: { name: "Ada" }, groups: [ "1" ] });
  });
});

describe("mailerlite/get-subscriber@1", () => {
  const input = { subscriber: "ada@example.com" };

  test("GET /subscribers/ada%40example.com: what it sends and what it answers", async () => {
    const out = await getSubscriber(input as any, ctx());
    expect(out).toEqual({ id: "3", email: "ada@example.com", status: "active", fields: { name: "Ada" }, groups: [ { id: "1", name: "News" } ] } as any);
    fits(out, getSubscriberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/subscribers/ada%40example.com");
  });
});

describe("mailerlite/list-groups@1", () => {
  const input = { name: "news" };

  test("GET /groups: what it sends and what it answers", async () => {
    const out = await listGroups(input as any, ctx());
    expect(out).toEqual({ groups: [ { id: "1", name: "News", active: 5 } ] } as any);
    fits(out, listGroupsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/groups");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "50", "filter[name]": "news", sort: "name" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertSubscriber, { email: "ada@example.com", fields: { name: "Ada" }, groups: [ "1" ] }, upsertSubscriberContract, "/subscribers"],
  [getSubscriber, { subscriber: "ada@example.com" }, getSubscriberContract, "/subscribers/ada%40example.com"],
  [listGroups, { name: "news" }, listGroupsContract, "/groups"],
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
    const e: any = await run(input, ctx({ connections: { mailerlite: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
