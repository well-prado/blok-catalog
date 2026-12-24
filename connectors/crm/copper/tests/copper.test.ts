// The copper nodes against the fake Copper: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchPeople from "../nodes/v1/copper/search-people/search-people";
import searchPeopleContract from "../nodes/v1/copper/search-people/search-people.contract.json";
import createPerson from "../nodes/v1/copper/create-person/create-person";
import createPersonContract from "../nodes/v1/copper/create-person/create-person.contract.json";
import upsertLead from "../nodes/v1/copper/upsert-lead/upsert-lead";
import upsertLeadContract from "../nodes/v1/copper/upsert-lead/upsert-lead.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-copper-apikey", email: "fake-copper-email" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { copper: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("copper/search-people@1", () => {
  const input = { emails: [ "ada@example.com" ] };

  test("POST /people/search: what it sends and what it answers", async () => {
    const out = await searchPeople(input as any, ctx());
    expect(out).toEqual({ people: [ { id: "7", name: "Ada Lovelace", title: null, companyName: "Acme", emails: [ "ada@example.com" ], phones: [] } ], total: 1 } as any);
    fits(out, searchPeopleContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/people/search");
    expect(req.body).toEqual({ emails: [ "ada@example.com" ], page_size: 20, page_number: 1, sort_by: "name" });
  });
});

describe("copper/create-person@1", () => {
  const input = { name: "Ada Lovelace", email: "ada@example.com" };

  test("POST /people: what it sends and what it answers", async () => {
    const out = await createPerson(input as any, ctx());
    expect(out).toEqual({ status: "created", person: { id: "7", name: "Ada Lovelace", title: null, companyName: "Acme", emails: [ "ada@example.com" ], phones: [] } } as any);
    fits(out, createPersonContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/people");
    expect(req.body).toEqual({ name: "Ada Lovelace", emails: [ { email: "ada@example.com", category: "work" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPerson(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPersonContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("copper/upsert-lead@1", () => {
  const input = { email: "ada@example.com", name: "Ada" };

  test("PUT /leads/upsert: what it sends and what it answers", async () => {
    const out = await upsertLead(input as any, ctx());
    expect(out).toEqual({ id: "8982702", name: "Ada" } as any);
    fits(out, upsertLeadContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/leads/upsert");
    expect(req.body).toEqual({ properties: { name: "Ada", email: { email: "ada@example.com", category: "work" } }, match: { field_name: "email", field_value: "ada@example.com" } });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchPeople, { emails: [ "ada@example.com" ] }, searchPeopleContract, "/people/search"],
  [createPerson, { name: "Ada Lovelace", email: "ada@example.com" }, createPersonContract, "/people"],
  [upsertLead, { email: "ada@example.com", name: "Ada" }, upsertLeadContract, "/leads/upsert"],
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
    const e: any = await run(input, ctx({ connections: { copper: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
