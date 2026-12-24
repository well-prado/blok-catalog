// The dropcontact nodes against the fake Dropcontact: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import enrich from "../nodes/v1/dropcontact/enrich/enrich";
import enrichContract from "../nodes/v1/dropcontact/enrich/enrich.contract.json";
import getEnrichment from "../nodes/v1/dropcontact/get-enrichment/get-enrichment";
import getEnrichmentContract from "../nodes/v1/dropcontact/get-enrichment/get-enrichment.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-dropcontact-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { dropcontact: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("dropcontact/enrich@1", () => {
  const input = { contacts: [ { firstName: "Ada", lastName: "Lovelace", company: "Analytical", ref: "7" } ] };

  test("POST /v1/enrich/all: what it sends and what it answers", async () => {
    const out = await enrich(input as any, ctx());
    expect(out).toEqual({ status: "requested", requestId: "r1", creditsLeft: 99 } as any);
    fits(out, enrichContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/enrich/all");
    expect(req.body).toEqual({ data: [ { first_name: "Ada", last_name: "Lovelace", company: "Analytical", custom_fields: { ref: "7" } } ] });
  });

  test("a step that has started before sends nothing: maybe_requested", async () => {
    const out = await enrich(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_requested");
    fits(out, enrichContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("dropcontact/get-enrichment@1", () => {
  const input = { requestId: "r1" };

  test("GET /v1/enrich/all/r1: what it sends and what it answers", async () => {
    const out = await getEnrichment(input as any, ctx());
    expect(out).toEqual({ done: true, contacts: [ { emails: [ { email: "ada@analytical.com", qualification: "nominative@pro" } ], firstName: "Ada", lastName: "Lovelace", job: null, phone: null, mobilePhone: null, linkedin: null, company: "Analytical", website: null, ref: "7" } ] } as any);
    fits(out, getEnrichmentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/enrich/all/r1");
  });

  test("still working: done is false", async () => {
    fake.script({ path: "/v1/enrich/all/r1", body: { error: false, success: false, reason: "Request not ready yet" } });
    expect(await getEnrichment(input, ctx())).toEqual({ done: false, contacts: [], reason: "Request not ready yet" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [enrich, { contacts: [ { firstName: "Ada", lastName: "Lovelace", company: "Analytical", ref: "7" } ] }, enrichContract, "/v1/enrich/all"],
  [getEnrichment, { requestId: "r1" }, getEnrichmentContract, "/v1/enrich/all/r1"],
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
    const e: any = await run(input, ctx({ connections: { dropcontact: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
