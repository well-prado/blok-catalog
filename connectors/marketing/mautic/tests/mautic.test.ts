// The mautic nodes against the fake Mautic: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createContact from "../nodes/v1/mautic/create-contact/create-contact";
import createContactContract from "../nodes/v1/mautic/create-contact/create-contact.contract.json";
import updateContact from "../nodes/v1/mautic/update-contact/update-contact";
import updateContactContract from "../nodes/v1/mautic/update-contact/update-contact.contract.json";
import findContacts from "../nodes/v1/mautic/find-contacts/find-contacts";
import findContactsContract from "../nodes/v1/mautic/find-contacts/find-contacts.contract.json";
import addToSegment from "../nodes/v1/mautic/add-to-segment/add-to-segment";
import addToSegmentContract from "../nodes/v1/mautic/add-to-segment/add-to-segment.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { username: "fake-mautic-username", password: "fake-mautic-password" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { mautic: { ...conn, url: fake.url } },
  ...over,
});

describe("mautic/create-contact@1", () => {
  const input = { email: "ada@example.com", firstName: "Ada", tags: [ "vip" ], fields: { city: "Santos" } };

  test("POST /api/contacts/new: what it sends and what it answers", async () => {
    const out = await createContact(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 47 } as any);
    fits(out, createContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/contacts/new");
    expect(req.body).toEqual({ city: "Santos", email: "ada@example.com", firstname: "Ada", tags: [ "vip" ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createContact(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createContactContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("mautic/update-contact@1", () => {
  const input = { contactId: 47, fields: { firstname: "Ada" } };

  test("PATCH /api/contacts/47/edit: what it sends and what it answers", async () => {
    const out = await updateContact(input as any, ctx());
    expect(out).toEqual({ id: 47, email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", points: 10 } as any);
    fits(out, updateContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/api/contacts/47/edit");
    expect(req.body).toEqual({ firstname: "Ada" });
  });
});

describe("mautic/find-contacts@1", () => {
  const input = { email: "ada@example.com" };

  test("GET /api/contacts: what it sends and what it answers", async () => {
    const out = await findContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: 47, email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", points: 10 } ], total: 1 } as any);
    fits(out, findContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/contacts");
    expect(Object.fromEntries(req.query)).toEqual({ "where[0][col]": "email", "where[0][expr]": "eq", "where[0][val]": "ada@example.com", limit: "30" });
  });
});

describe("mautic/add-to-segment@1", () => {
  const input = { segmentId: 3, contactId: 47 };

  test("POST /api/segments/3/contact/47/add: what it sends and what it answers", async () => {
    const out = await addToSegment(input as any, ctx());
    expect(out).toEqual({ added: true } as any);
    fits(out, addToSegmentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/segments/3/contact/47/add");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createContact, { email: "ada@example.com", firstName: "Ada", tags: [ "vip" ], fields: { city: "Santos" } }, createContactContract, "/api/contacts/new"],
  [updateContact, { contactId: 47, fields: { firstname: "Ada" } }, updateContactContract, "/api/contacts/47/edit"],
  [findContacts, { email: "ada@example.com" }, findContactsContract, "/api/contacts"],
  [addToSegment, { segmentId: 3, contactId: 47 }, addToSegmentContract, "/api/segments/3/contact/47/add"],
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
    const e: any = await run(input, ctx({ connections: { mautic: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
