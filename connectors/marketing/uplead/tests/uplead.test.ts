// The uplead nodes against the fake UpLead: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import findCompany from "../nodes/v1/uplead/find-company/find-company";
import findCompanyContract from "../nodes/v1/uplead/find-company/find-company.contract.json";
import findPerson from "../nodes/v1/uplead/find-person/find-person";
import findPersonContract from "../nodes/v1/uplead/find-person/find-person.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-uplead-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { uplead: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("uplead/find-company@1", () => {
  const input = { domain: "acme.com" };

  test("POST /company-search: what it sends and what it answers", async () => {
    const out = await findCompany(input as any, ctx());
    expect(out).toEqual({ company: { id: "c1", name: "Acme", domain: "acme.com", industry: "Software", employees: "51-200", revenue: null, country: "United States", city: "Austin", phone: "+1 512", linkedinUrl: "https://www.linkedin.com/company/acme", logoUrl: "https://logo.uplead.com/acme.com" }, creditsLeft: 100 } as any);
    fits(out, findCompanyContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/company-search");
    expect(req.body).toEqual({ domain: "acme.com" });
  });
});

describe("uplead/find-person@1", () => {
  const input = { email: "ada@acme.com" };

  test("POST /person-search: what it sends and what it answers", async () => {
    const out = await findPerson(input as any, ctx());
    expect(out).toEqual({ id: "p1", firstName: "Ada", lastName: "Lovelace", title: "Engineer", email: "ada@acme.com", emailStatus: "valid", phone: null, linkedinUrl: null, creditsLeft: 99 } as any);
    fits(out, findPersonContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/person-search");
    expect(req.body).toEqual({ email: "ada@acme.com" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [findCompany, { domain: "acme.com" }, findCompanyContract, "/company-search"],
  [findPerson, { email: "ada@acme.com" }, findPersonContract, "/person-search"],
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
    const e: any = await run(input, ctx({ connections: { uplead: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
