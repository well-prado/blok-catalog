// The intercom nodes against the fake Intercom: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/inbox";
import findContacts from "../nodes/v1/intercom/find-contacts/find-contacts";
import findContactsContract from "../nodes/v1/intercom/find-contacts/find-contacts.contract.json";
import createContact from "../nodes/v1/intercom/create-contact/create-contact";
import createContactContract from "../nodes/v1/intercom/create-contact/create-contact.contract.json";
import updateContact from "../nodes/v1/intercom/update-contact/update-contact";
import updateContactContract from "../nodes/v1/intercom/update-contact/update-contact.contract.json";
import tagContact from "../nodes/v1/intercom/tag-contact/tag-contact";
import tagContactContract from "../nodes/v1/intercom/tag-contact/tag-contact.contract.json";
import searchConversations from "../nodes/v1/intercom/search-conversations/search-conversations";
import searchConversationsContract from "../nodes/v1/intercom/search-conversations/search-conversations.contract.json";
import replyConversation from "../nodes/v1/intercom/reply-conversation/reply-conversation";
import replyConversationContract from "../nodes/v1/intercom/reply-conversation/reply-conversation.contract.json";
import closeConversation from "../nodes/v1/intercom/close-conversation/close-conversation";
import closeConversationContract from "../nodes/v1/intercom/close-conversation/close-conversation.contract.json";
import verifyWebhook from "../nodes/v1/intercom/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/intercom/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./failures";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-intercom-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { intercom: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("intercom/find-contacts@1", () => {
  const input = { email: "ana@example.com" };

  test("POST /contacts/search: what it sends and what it answers", async () => {
    const out = await findContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { contactId: "c1", externalId: "42", email: "ana@example.com", name: "Ana", phone: null, role: "user", customAttributes: { plan: "pro" }, createdAt: 1700000000, lastSeenAt: null } ], total: 1, cursor: "abc" } as any);
    fits(out, findContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/search");
    expect(req.body).toEqual({ query: { field: "email", operator: "=", value: "ana@example.com" }, pagination: { per_page: 50 } });
  });
});

describe("intercom/create-contact@1", () => {
  const input = { email: "ana@example.com", name: "Ana" };

  test("POST /contacts: what it sends and what it answers", async () => {
    const out = await createContact(input as any, ctx());
    expect(out).toEqual({ contactId: "c1", externalId: "42", email: "ana@example.com", name: "Ana", phone: null, role: "user", customAttributes: { plan: "pro" }, createdAt: 1700000000, lastSeenAt: null } as any);
    fits(out, createContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts");
    expect(req.body).toEqual({ role: "user", email: "ana@example.com", name: "Ana" });
  });
});

describe("intercom/update-contact@1", () => {
  const input = { contactId: "c1", customAttributes: { plan: "pro" } };

  test("PUT /contacts/c1: what it sends and what it answers", async () => {
    const out = await updateContact(input as any, ctx());
    expect(out).toEqual({ contactId: "c1", externalId: "42", email: "ana@example.com", name: "Ana", phone: null, role: "user", customAttributes: { plan: "pro" }, createdAt: 1700000000, lastSeenAt: null } as any);
    fits(out, updateContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/contacts/c1");
    expect(req.body).toEqual({ custom_attributes: { plan: "pro" } });
  });
});

describe("intercom/tag-contact@1", () => {
  const input = { contactId: "c1", tag: "vip" };

  test("POST /contacts/c1/tags: what it sends and what it answers", async () => {
    const out = await tagContact(input as any, ctx());
    expect(out).toEqual({ tagId: "t1" } as any);
    fits(out, tagContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/c1/tags");
    expect(req.body).toEqual({ id: "t1" });
  });
});

describe("intercom/search-conversations@1", () => {
  const input = { state: "open" };

  test("POST /conversations/search: what it sends and what it answers", async () => {
    const out = await searchConversations(input as any, ctx());
    expect(out).toEqual({ conversations: [ { conversationId: "9", title: null, state: "open", read: false, priority: false, contactIds: [ "c1" ], adminId: "7", firstMessage: "<p>Help</p>", createdAt: 1, updatedAt: 2, waitingSince: null } ], total: 1, cursor: null } as any);
    fits(out, searchConversationsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/conversations/search");
    expect(req.body).toEqual({ query: { operator: "AND", value: [ { field: "state", operator: "=", value: "open" }, { field: "updated_at", operator: ">", value: 0 } ] }, sort: { field: "updated_at", order: "descending" }, pagination: { per_page: 50 } });
  });
});

describe("intercom/reply-conversation@1", () => {
  const input = { conversationId: "9", adminId: "7", body: "Hi" };

  test("POST /conversations/9/reply: what it sends and what it answers", async () => {
    const out = await replyConversation(input as any, ctx());
    expect(out).toEqual({ status: "sent" } as any);
    fits(out, replyConversationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/conversations/9/reply");
    expect(req.body).toEqual({ message_type: "comment", type: "admin", admin_id: "7", body: "Hi" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await replyConversation(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, replyConversationContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("intercom/close-conversation@1", () => {
  const input = { conversationId: "9", adminId: "7", action: "close" };

  test("POST /conversations/9/parts: what it sends and what it answers", async () => {
    const out = await closeConversation(input as any, ctx());
    expect(out).toEqual({ state: "closed" } as any);
    fits(out, closeConversationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/conversations/9/parts");
    expect(req.body).toEqual({ message_type: "close", type: "admin", admin_id: "7" });
  });
});

describe("intercom/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { intercom: { clientSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha1=32f3b3a6fb4e6714adf9a490fb9104024f4c63e0","body":"{\"type\":\"notification_event\",\"topic\":\"conversation.user.created\",\"data\":{\"item\":{\"id\":\"1\"}}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"topic":"conversation.user.created","event":{"type":"notification_event","topic":"conversation.user.created","data":{"item":{"id":"1"}}}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("clientSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [findContacts, { email: "ana@example.com" }, findContactsContract, "/contacts/search"],
  [createContact, { email: "ana@example.com", name: "Ana" }, createContactContract, "/contacts"],
  [updateContact, { contactId: "c1", customAttributes: { plan: "pro" } }, updateContactContract, "/contacts/c1"],
  [tagContact, { contactId: "c1", tag: "vip" }, tagContactContract, "/tags"],
  [searchConversations, { state: "open" }, searchConversationsContract, "/conversations/search"],
  [replyConversation, { conversationId: "9", adminId: "7", body: "Hi" }, replyConversationContract, "/conversations/9/reply"],
  [closeConversation, { conversationId: "9", adminId: "7", action: "close" }, closeConversationContract, "/conversations/9/parts"],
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
    const e: any = await run(input, ctx({ connections: { intercom: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
