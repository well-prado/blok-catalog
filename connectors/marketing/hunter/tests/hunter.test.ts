// The hunter nodes against the fake Hunter: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import findEmail from "../nodes/v1/hunter/find-email/find-email";
import findEmailContract from "../nodes/v1/hunter/find-email/find-email.contract.json";
import verifyEmail from "../nodes/v1/hunter/verify-email/verify-email";
import verifyEmailContract from "../nodes/v1/hunter/verify-email/verify-email.contract.json";
import searchDomain from "../nodes/v1/hunter/search-domain/search-domain";
import searchDomainContract from "../nodes/v1/hunter/search-domain/search-domain.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-hunter-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { hunter: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("hunter/find-email@1", () => {
  const input = { domain: "example.com", firstName: "Ada", lastName: "Lovelace" };

  test("GET /v2/email-finder: what it sends and what it answers", async () => {
    const out = await findEmail(input as any, ctx());
    expect(out).toEqual({ email: "ada@example.com", score: 97, position: "CTO", verification: "valid" } as any);
    fits(out, findEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/email-finder");
    expect(Object.fromEntries(req.query)).toEqual({ domain: "example.com", first_name: "Ada", last_name: "Lovelace" });
  });

  test("403 too_many_requests is the rate limit", async () => {
    fake.script({ path: "/v2/email-finder", status: 403, body: { errors: [{ id: "too_many_requests", code: 403, details: "slow down" }] } });
    expect((await failure(findEmail(input, ctx()), findEmailContract, conn)).code).toBe("rate_limited");
  });
});

describe("hunter/verify-email@1", () => {
  const input = { email: "ada@example.com" };

  test("GET /v2/email-verifier: what it sends and what it answers", async () => {
    const out = await verifyEmail(input as any, ctx());
    expect(out).toEqual({ done: true, verification: "valid", score: 100 } as any);
    fits(out, verifyEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/email-verifier");
    expect(Object.fromEntries(req.query)).toEqual({ email: "ada@example.com" });
  });

  test("202: still checking", async () => {
    fake.script({ path: "/v2/email-verifier", status: 202, body: { data: {} } });
    expect(await verifyEmail(input, ctx())).toEqual({ done: false, verification: null, score: null });
  });
});

describe("hunter/search-domain@1", () => {
  const input = { domain: "example.com" };

  test("GET /v2/domain-search: what it sends and what it answers", async () => {
    const out = await searchDomain(input as any, ctx());
    expect(out).toEqual({ organization: "Example", pattern: "{first}", emails: [ { email: "ada@example.com", firstName: "Ada", lastName: null, position: null, confidence: 92 } ], total: 1 } as any);
    fits(out, searchDomainContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/domain-search");
    expect(Object.fromEntries(req.query)).toEqual({ domain: "example.com", limit: "10" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [findEmail, { domain: "example.com", firstName: "Ada", lastName: "Lovelace" }, findEmailContract, "/v2/email-finder"],
  [verifyEmail, { email: "ada@example.com" }, verifyEmailContract, "/v2/email-verifier"],
  [searchDomain, { domain: "example.com" }, searchDomainContract, "/v2/domain-search"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [429, "quota_exceeded"],
    [451, "provider_rejected"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { hunter: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
