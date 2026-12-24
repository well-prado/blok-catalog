// The freshsales nodes against the fake Freshsales: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertContact from "../nodes/v1/freshsales/upsert-contact/upsert-contact";
import upsertContactContract from "../nodes/v1/freshsales/upsert-contact/upsert-contact.contract.json";
import createDeal from "../nodes/v1/freshsales/create-deal/create-deal";
import createDealContract from "../nodes/v1/freshsales/create-deal/create-deal.contract.json";
import findContact from "../nodes/v1/freshsales/find-contact/find-contact";
import findContactContract from "../nodes/v1/freshsales/find-contact/find-contact.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { domain: "fake-freshsales-domain", apiKey: "fake-freshsales-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { freshsales: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("freshsales/upsert-contact@1", () => {
  const input = { email: "ada@example.com", firstName: "Ada" };

  test("POST /contacts/upsert: what it sends and what it answers", async () => {
    const out = await upsertContact(input as any, ctx());
    expect(out).toEqual({ contact: { id: "1", firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", phone: "+5511", jobTitle: null } } as any);
    fits(out, upsertContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/upsert");
    expect(req.body).toEqual({ unique_identifier: { emails: "ada@example.com" }, contact: { emails: "ada@example.com", first_name: "Ada" } });
  });
});

describe("freshsales/create-deal@1", () => {
  const input = { name: "Site", amount: 1000, contactIds: [ 1 ] };

  test("POST /deals: what it sends and what it answers", async () => {
    const out = await createDeal(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "5" } as any);
    fits(out, createDealContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/deals");
    expect(req.body).toEqual({ deal: { name: "Site", amount: 1000, contacts_added_list: [ 1 ] } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createDeal(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createDealContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("freshsales/find-contact@1", () => {
  const input = { email: "ada@example.com" };

  test("GET /lookup: what it sends and what it answers", async () => {
    const out = await findContact(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: "1", firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", phone: "+5511", jobTitle: null } ] } as any);
    fits(out, findContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/lookup");
    expect(Object.fromEntries(req.query)).toEqual({ q: "ada@example.com", f: "email", entities: "contact" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertContact, { email: "ada@example.com", firstName: "Ada" }, upsertContactContract, "/contacts/upsert"],
  [createDeal, { name: "Site", amount: 1000, contactIds: [ 1 ] }, createDealContract, "/deals"],
  [findContact, { email: "ada@example.com" }, findContactContract, "/lookup"],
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
    const e: any = await run(input, ctx({ connections: { freshsales: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
