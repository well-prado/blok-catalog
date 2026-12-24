// The egoi nodes against the fake E-goi: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import addContact from "../nodes/v1/egoi/add-contact/add-contact";
import addContactContract from "../nodes/v1/egoi/add-contact/add-contact.contract.json";
import updateContact from "../nodes/v1/egoi/update-contact/update-contact";
import updateContactContract from "../nodes/v1/egoi/update-contact/update-contact.contract.json";
import findContact from "../nodes/v1/egoi/find-contact/find-contact";
import findContactContract from "../nodes/v1/egoi/find-contact/find-contact.contract.json";
import tagContacts from "../nodes/v1/egoi/tag-contacts/tag-contacts";
import tagContactsContract from "../nodes/v1/egoi/tag-contacts/tag-contacts.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-egoi-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { egoi: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("egoi/add-contact@1", () => {
  const input = { listId: 1, email: "ada@example.com", firstName: "Ada", fields: [ { id: 3, value: "pro" } ] };

  test("POST /lists/1/contacts: what it sends and what it answers", async () => {
    const out = await addContact(input as any, ctx());
    expect(out).toEqual({ id: "abc123" } as any);
    fits(out, addContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/lists/1/contacts");
    expect(req.body).toEqual({ base: { email: "ada@example.com", first_name: "Ada", status: "active" }, extra: [ { field_id: 3, value: "pro" } ] });
  });
});

describe("egoi/update-contact@1", () => {
  const input = { listId: 1, id: "abc123", firstName: "Ada" };

  test("PATCH /lists/1/contacts/abc123: what it sends and what it answers", async () => {
    const out = await updateContact(input as any, ctx());
    expect(out).toEqual({ id: "abc123" } as any);
    fits(out, updateContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/lists/1/contacts/abc123");
    expect(req.body).toEqual({ base: { first_name: "Ada" } });
  });
});

describe("egoi/find-contact@1", () => {
  const input = { value: "ada@example.com" };

  test("GET /contacts/search: what it sends and what it answers", async () => {
    const out = await findContact(input as any, ctx());
    expect(out).toEqual({ found: [ { id: "abc123", listId: 1 } ] } as any);
    fits(out, findContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/contacts/search");
    expect(Object.fromEntries(req.query)).toEqual({ type: "email", contact: "ada@example.com" });
  });
});

describe("egoi/tag-contacts@1", () => {
  const input = { listId: 1, tagId: 9, contactIds: [ "abc123" ] };

  test("POST /lists/1/contacts/actions/attach-tag: what it sends and what it answers", async () => {
    const out = await tagContacts(input as any, ctx());
    expect(out).toEqual({ accepted: true } as any);
    fits(out, tagContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/lists/1/contacts/actions/attach-tag");
    expect(req.body).toEqual({ tag_id: 9, contacts: [ "abc123" ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [addContact, { listId: 1, email: "ada@example.com", firstName: "Ada", fields: [ { id: 3, value: "pro" } ] }, addContactContract, "/lists/1/contacts"],
  [updateContact, { listId: 1, id: "abc123", firstName: "Ada" }, updateContactContract, "/lists/1/contacts/abc123"],
  [findContact, { value: "ada@example.com" }, findContactContract, "/contacts/search"],
  [tagContacts, { listId: 1, tagId: 9, contactIds: [ "abc123" ] }, tagContactsContract, "/lists/1/contacts/actions/attach-tag"],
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
    const e: any = await run(input, ctx({ connections: { egoi: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
