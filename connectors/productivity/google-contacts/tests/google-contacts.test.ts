// The google-contacts nodes against the fake the Google People API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createContact from "../nodes/v1/google-contacts/create-contact/create-contact";
import createContactContract from "../nodes/v1/google-contacts/create-contact/create-contact.contract.json";
import updateContact from "../nodes/v1/google-contacts/update-contact/update-contact";
import updateContactContract from "../nodes/v1/google-contacts/update-contact/update-contact.contract.json";
import searchContacts from "../nodes/v1/google-contacts/search-contacts/search-contacts";
import searchContactsContract from "../nodes/v1/google-contacts/search-contacts/search-contacts.contract.json";
import listContacts from "../nodes/v1/google-contacts/list-contacts/list-contacts";
import listContactsContract from "../nodes/v1/google-contacts/list-contacts/list-contacts.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-contacts-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-contacts/create-contact@1", () => {
  const input = { firstName: "Ada", emails: [ "ada@example.com" ] };

  test("POST /v1/people:createContact: what it sends and what it answers", async () => {
    const out = await createContact(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "people/c1" } as any);
    fits(out, createContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/people:createContact");
    expect(Object.fromEntries(req.query)).toEqual({ personFields: "names,emailAddresses,phoneNumbers,organizations" });
    expect(req.body).toEqual({ names: [ { givenName: "Ada" } ], emailAddresses: [ { value: "ada@example.com" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createContact(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createContactContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("google-contacts/update-contact@1", () => {
  const input = { contactId: "people/c1", phones: [ "+5511999990000" ] };

  test("PATCH /v1/people/c1:updateContact: what it sends and what it answers", async () => {
    const out = await updateContact(input as any, ctx());
    expect(out).toEqual({ id: "people/c1", name: "Ada Lovelace", emails: [ "ada@example.com" ], phones: [ "+5511999990000" ], company: "Analytical", jobTitle: "Engineer" } as any);
    fits(out, updateContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/v1/people/c1:updateContact");
    expect(Object.fromEntries(req.query)).toEqual({ updatePersonFields: "phoneNumbers", personFields: "names,emailAddresses,phoneNumbers,organizations" });
    expect(req.body).toEqual({ etag: "e1", phoneNumbers: [ { value: "+5511999990000" } ] });
  });
});

describe("google-contacts/search-contacts@1", () => {
  const input = { query: "ada" };

  test("GET /v1/people:searchContacts: what it sends and what it answers", async () => {
    const out = await searchContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: "people/c1", name: "Ada Lovelace", emails: [ "ada@example.com" ], phones: [ "+5511999990000" ], company: "Analytical", jobTitle: "Engineer" } ] } as any);
    fits(out, searchContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/people:searchContacts");
    expect(Object.fromEntries(req.query)).toEqual({ query: "ada", readMask: "names,emailAddresses,phoneNumbers,organizations", pageSize: "10" });
  });
});

describe("google-contacts/list-contacts@1", () => {
  const input = { limit: 1 };

  test("GET /v1/people/me/connections: what it sends and what it answers", async () => {
    const out = await listContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: "people/c1", name: "Ada Lovelace", emails: [ "ada@example.com" ], phones: [ "+5511999990000" ], company: "Analytical", jobTitle: "Engineer" } ], nextPageToken: "n1" } as any);
    fits(out, listContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/people/me/connections");
    expect(Object.fromEntries(req.query)).toEqual({ personFields: "names,emailAddresses,phoneNumbers,organizations", pageSize: "1", sortOrder: "LAST_MODIFIED_DESCENDING" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createContact, { firstName: "Ada", emails: [ "ada@example.com" ] }, createContactContract, "/v1/people:createContact"],
  [updateContact, { contactId: "people/c1", phones: [ "+5511999990000" ] }, updateContactContract, "/v1/people/c1"],
  [searchContacts, { query: "ada" }, searchContactsContract, "/v1/people:searchContacts"],
  [listContacts, { limit: 1 }, listContactsContract, "/v1/people/me/connections"],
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
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
