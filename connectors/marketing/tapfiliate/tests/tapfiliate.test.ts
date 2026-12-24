// The tapfiliate nodes against the fake Tapfiliate: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import trackConversion from "../nodes/v1/tapfiliate/track-conversion/track-conversion";
import trackConversionContract from "../nodes/v1/tapfiliate/track-conversion/track-conversion.contract.json";
import createCustomer from "../nodes/v1/tapfiliate/create-customer/create-customer";
import createCustomerContract from "../nodes/v1/tapfiliate/create-customer/create-customer.contract.json";
import findAffiliates from "../nodes/v1/tapfiliate/find-affiliates/find-affiliates";
import findAffiliatesContract from "../nodes/v1/tapfiliate/find-affiliates/find-affiliates.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-tapfiliate-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { tapfiliate: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("tapfiliate/track-conversion@1", () => {
  const input = { externalId: "o1", amount: 100, referralCode: "ada" };

  test("POST /conversions/: what it sends and what it answers", async () => {
    const out = await trackConversion(input as any, ctx());
    expect(out).toEqual({ status: "recorded", id: "1", affiliateId: "ada1", commission: 10 } as any);
    fits(out, trackConversionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/conversions/");
    expect(req.body).toEqual({ external_id: "o1", amount: 100, referral_code: "ada" });
  });

  test("a step that has started before sends nothing: maybe_recorded", async () => {
    const out = await trackConversion(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_recorded");
    fits(out, trackConversionContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("tapfiliate/create-customer@1", () => {
  const input = { customerId: "u1", referralCode: "ada" };

  test("POST /customers/: what it sends and what it answers", async () => {
    const out = await createCustomer(input as any, ctx());
    expect(out).toEqual({ id: "cu_1", affiliateId: "ada1" } as any);
    fits(out, createCustomerContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/customers/");
    expect(req.body).toEqual({ customer_id: "u1", referral_code: "ada" });
  });
});

describe("tapfiliate/find-affiliates@1", () => {
  const input = { email: "ada@example.com" };

  test("GET /affiliates/: what it sends and what it answers", async () => {
    const out = await findAffiliates(input as any, ctx());
    expect(out).toEqual({ affiliates: [ { id: "ada1", firstName: "Ada", lastName: "L", email: "ada@example.com", createdAt: "2026-01-01T00:00:00Z" } ] } as any);
    fits(out, findAffiliatesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/affiliates/");
    expect(Object.fromEntries(req.query)).toEqual({ email: "ada@example.com" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [trackConversion, { externalId: "o1", amount: 100, referralCode: "ada" }, trackConversionContract, "/conversions/"],
  [createCustomer, { customerId: "u1", referralCode: "ada" }, createCustomerContract, "/customers/"],
  [findAffiliates, { email: "ada@example.com" }, findAffiliatesContract, "/affiliates/"],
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
    const e: any = await run(input, ctx({ connections: { tapfiliate: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
