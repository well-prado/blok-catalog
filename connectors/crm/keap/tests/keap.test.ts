// The keap nodes against the fake Keap: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import upsertContact from "../nodes/v1/keap/upsert-contact/upsert-contact";
import upsertContactContract from "../nodes/v1/keap/upsert-contact/upsert-contact.contract.json";
import findContacts from "../nodes/v1/keap/find-contacts/find-contacts";
import findContactsContract from "../nodes/v1/keap/find-contacts/find-contacts.contract.json";
import applyTag from "../nodes/v1/keap/apply-tag/apply-tag";
import applyTagContract from "../nodes/v1/keap/apply-tag/apply-tag.contract.json";
import addNote from "../nodes/v1/keap/add-note/add-note";
import addNoteContract from "../nodes/v1/keap/add-note/add-note.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-keap-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { keap: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("keap/upsert-contact@1", () => {
  const input = { email: "ada@example.com", firstName: "Ada" };

  test("POST /contacts: what it sends and what it answers", async () => {
    const out = await upsertContact(input as any, ctx());
    expect(out).toEqual({ contact: { id: "7", email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", phone: "+5511999990000", tagIds: [ "3" ] } } as any);
    fits(out, upsertContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts");
    expect(Object.fromEntries(req.query)).toEqual({ duplicate_option: "Email" });
    expect(req.body).toEqual({ email_addresses: [ { email: "ada@example.com", field: "EMAIL1" } ], given_name: "Ada" });
  });
});

describe("keap/find-contacts@1", () => {
  const input = { email: "ada@example.com", lastName: "Lovelace" };

  test("GET /contacts: what it sends and what it answers", async () => {
    const out = await findContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: "7", email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", phone: "+5511999990000", tagIds: [ "3" ] } ], cursor: null } as any);
    fits(out, findContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/contacts");
    expect(Object.fromEntries(req.query)).toEqual({ filter: "email==ada@example.com;family_name==Lovelace", page_size: "50", fields: "id,given_name,family_name,email_addresses,phone_numbers,tag_ids" });
  });
});

describe("keap/apply-tag@1", () => {
  const input = { tagId: "3", contactIds: [ "7" ] };

  test("POST /tags/3/contacts:applyTags: what it sends and what it answers", async () => {
    const out = await applyTag(input as any, ctx());
    expect(out).toEqual({ done: true } as any);
    fits(out, applyTagContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/tags/3/contacts:applyTags");
    expect(req.body).toEqual({ contact_ids: [ "7" ] });
  });
});

describe("keap/add-note@1", () => {
  const input = { contactId: "7", userId: "1", text: "Called", type: "Call" };

  test("POST /contacts/7/notes: what it sends and what it answers", async () => {
    const out = await addNote(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "55" } as any);
    fits(out, addNoteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/7/notes");
    expect(req.body).toEqual({ user_id: "1", text: "Called", type: "Call" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addNote(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addNoteContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [upsertContact, { email: "ada@example.com", firstName: "Ada" }, upsertContactContract, "/contacts"],
  [findContacts, { email: "ada@example.com", lastName: "Lovelace" }, findContactsContract, "/contacts"],
  [applyTag, { tagId: "3", contactIds: [ "7" ] }, applyTagContract, "/tags/3/contacts:applyTags"],
  [addNote, { contactId: "7", userId: "1", text: "Called", type: "Call" }, addNoteContract, "/contacts/7/notes"],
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
    const e: any = await run(input, ctx({ connections: { keap: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
