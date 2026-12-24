// The highlevel nodes against the fake HighLevel: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/contacts";
import getContact from "../nodes/v1/highlevel/get-contact/get-contact";
import getContactContract from "../nodes/v1/highlevel/get-contact/get-contact.contract.json";
import findContacts from "../nodes/v1/highlevel/find-contacts/find-contacts";
import findContactsContract from "../nodes/v1/highlevel/find-contacts/find-contacts.contract.json";
import tagContact from "../nodes/v1/highlevel/tag-contact/tag-contact";
import tagContactContract from "../nodes/v1/highlevel/tag-contact/tag-contact.contract.json";
import addNote from "../nodes/v1/highlevel/add-note/add-note";
import addNoteContract from "../nodes/v1/highlevel/add-note/add-note.contract.json";
import createTask from "../nodes/v1/highlevel/create-task/create-task";
import createTaskContract from "../nodes/v1/highlevel/create-task/create-task.contract.json";
import verifyWebhook from "../nodes/v1/highlevel/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/highlevel/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-highlevel-token", locationId: "fake-highlevel-locationid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { highlevel: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("highlevel/get-contact@1", () => {
  const input = { contactId: "c1" };

  test("GET /contacts/c1: what it sends and what it answers", async () => {
    const out = await getContact(input as any, ctx());
    expect(out).toEqual({ id: "c1", firstName: "Ana", lastName: "Dias", email: "ana@example.com", phone: null, companyName: null, source: null, tags: [ "vip" ], assignedTo: null, dateAdded: "2026-12-01T00:00:00Z", customFields: [ { id: "f1", value: "x" } ] } as any);
    fits(out, getContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/contacts/c1");
    expect(req.headers.get("version")).toBe("2021-07-28");
  });
});

describe("highlevel/find-contacts@1", () => {
  const input = { query: "ana" };

  test("POST /contacts/search: what it sends and what it answers", async () => {
    const out = await findContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: "c1", firstName: "Ana", lastName: "Dias", email: "ana@example.com", phone: null, companyName: null, source: null, tags: [ "vip" ], assignedTo: null, dateAdded: "2026-12-01T00:00:00Z", customFields: [ { id: "f1", value: "x" } ] } ], total: 1 } as any);
    fits(out, findContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/search");
    expect(req.body).toEqual({ locationId: "fake-highlevel-locationid", query: "ana", page: 1, pageLimit: 20 });
  });
});

describe("highlevel/tag-contact@1", () => {
  const input = { contactId: "c1", tags: [ "vip" ] };

  test("POST /contacts/c1/tags: what it sends and what it answers", async () => {
    const out = await tagContact(input as any, ctx());
    expect(out).toEqual({ tags: [ "vip" ] } as any);
    fits(out, tagContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/c1/tags");
    expect(req.body).toEqual({ tags: [ "vip" ] });
  });
});

describe("highlevel/add-note@1", () => {
  const input = { contactId: "c1", body: "Called" };

  test("POST /contacts/c1/notes: what it sends and what it answers", async () => {
    const out = await addNote(input as any, ctx());
    expect(out).toEqual({ status: "created", noteId: "n1" } as any);
    fits(out, addNoteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/c1/notes");
    expect(req.body).toEqual({ body: "Called" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addNote(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addNoteContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("highlevel/create-task@1", () => {
  const input = { contactId: "c1", title: "Call", dueAt: "2027-01-10T12:00:00Z" };

  test("POST /contacts/c1/tasks: what it sends and what it answers", async () => {
    const out = await createTask(input as any, ctx());
    expect(out).toEqual({ status: "created", taskId: "t1" } as any);
    fits(out, createTaskContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/c1/tasks");
    expect(req.body).toEqual({ title: "Call", dueDate: "2027-01-10T12:00:00Z", completed: false });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTask(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTaskContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("highlevel/verify-webhook@1", () => {
  const input = { signature: "ocHXOrU7lzxLRGmp7TkXjt9a8Quv/PzZkVlEpuEvVQOgYV/5++WN97AOLriO59YtnVJ1E/3aQ7rQgPopPGuhCQ==", keyId: "testkey_12345678", body: "{\"type\":\"ContactCreate\",\"id\":\"c1\",\"locationId\":\"loc\",\"timestamp\":\"2026-12-24T00:00:00Z\"}" };

  test("GET /marketplace/webhook/verification-key/testkey_12345678: what it sends and what it answers", async () => {
    const out = await verifyWebhook(input as any, ctx());
    expect(out).toEqual({ type: "ContactCreate", event: { type: "ContactCreate", id: "c1", locationId: "loc", timestamp: "2026-12-24T00:00:00Z" } } as any);
    fits(out, verifyWebhookContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/marketplace/webhook/verification-key/testkey_12345678");
  });

  test("another body, or a key HighLevel does not have: invalid_signature", async () => {
    const code = (over: object) => failure(verifyWebhook({ ...input, ...over } as any, ctx()), verifyWebhookContract, conn).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ keyId: "unknown_12345678" })).toBe("invalid_signature");
  });

  test("HighLevel is down: upstream_unavailable, so its next try can pass", async () => {
    fake.script({ path: "/marketplace/webhook/verification-key/other___12345678", status: 503, body: refusal(503, "down") });
    expect((await failure(verifyWebhook({ ...input, keyId: "other___12345678" } as any, ctx()), verifyWebhookContract, conn)).code).toBe("upstream_unavailable");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getContact, { contactId: "c1" }, getContactContract, "/contacts/c1"],
  [findContacts, { query: "ana" }, findContactsContract, "/contacts/search"],
  [tagContact, { contactId: "c1", tags: [ "vip" ] }, tagContactContract, "/contacts/c1/tags"],
  [addNote, { contactId: "c1", body: "Called" }, addNoteContract, "/contacts/c1/notes"],
  [createTask, { contactId: "c1", title: "Call", dueAt: "2027-01-10T12:00:00Z" }, createTaskContract, "/contacts/c1/tasks"],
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
    if (status === 404 && ["highlevel/verify-webhook@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { highlevel: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
