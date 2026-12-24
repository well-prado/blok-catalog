// The chatwoot nodes against the fake Chatwoot: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createContact from "../nodes/v1/chatwoot/create-contact/create-contact";
import createContactContract from "../nodes/v1/chatwoot/create-contact/create-contact.contract.json";
import findContacts from "../nodes/v1/chatwoot/find-contacts/find-contacts";
import findContactsContract from "../nodes/v1/chatwoot/find-contacts/find-contacts.contract.json";
import updateContact from "../nodes/v1/chatwoot/update-contact/update-contact";
import updateContactContract from "../nodes/v1/chatwoot/update-contact/update-contact.contract.json";
import createConversation from "../nodes/v1/chatwoot/create-conversation/create-conversation";
import createConversationContract from "../nodes/v1/chatwoot/create-conversation/create-conversation.contract.json";
import sendMessage from "../nodes/v1/chatwoot/send-message/send-message";
import sendMessageContract from "../nodes/v1/chatwoot/send-message/send-message.contract.json";
import listMessages from "../nodes/v1/chatwoot/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/chatwoot/list-messages/list-messages.contract.json";
import listConversations from "../nodes/v1/chatwoot/list-conversations/list-conversations";
import listConversationsContract from "../nodes/v1/chatwoot/list-conversations/list-conversations.contract.json";
import setStatus from "../nodes/v1/chatwoot/set-status/set-status";
import setStatusContract from "../nodes/v1/chatwoot/set-status/set-status.contract.json";
import setLabels from "../nodes/v1/chatwoot/set-labels/set-labels";
import setLabelsContract from "../nodes/v1/chatwoot/set-labels/set-labels.contract.json";
import assignConversation from "../nodes/v1/chatwoot/assign-conversation/assign-conversation";
import assignConversationContract from "../nodes/v1/chatwoot/assign-conversation/assign-conversation.contract.json";
import verifyWebhook from "../nodes/v1/chatwoot/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/chatwoot/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-chatwoot-accesstoken", accountId: "fake-chatwoot-accountid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { chatwoot: { ...conn, url: fake.url } },
  ...over,
});

describe("chatwoot/create-contact@1", () => {
  const input = { name: "Ana", email: "ana@example.com", phone: "+5511999999999", identifier: "u1", customAttributes: { plan: "pro" }, inboxId: 1 };

  test("POST /api/v1/accounts/fake-chatwoot-accountid/contacts: what it sends and what it answers", async () => {
    const out = await createContact(input as any, ctx());
    expect(out).toEqual({ status: "created", contact: { id: 1, name: "Ana", email: "ana@example.com", phone: "+5511999999999", identifier: "u1", customAttributes: { plan: "pro" }, createdAt: "2026-02-02T02:40:00.000Z" } } as any);
    fits(out, createContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/contacts");
    expect(req.body).toEqual({ name: "Ana", email: "ana@example.com", phone_number: "+5511999999999", identifier: "u1", custom_attributes: { plan: "pro" }, inbox_id: 1 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createContact(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createContactContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("an e-mail another contact has: conflict", async () => {
    fake.script({ path: "/api/v1/accounts/fake-chatwoot-accountid/contacts", status: 422, body: { message: "Email has already been taken", attributes: ["email"] } });
    expect((await failure(createContact(input, ctx()), createContactContract, conn)).code).toBe("conflict");
  });
});

describe("chatwoot/find-contacts@1", () => {
  const input = { query: "ana@example.com" };

  test("GET /api/v1/accounts/fake-chatwoot-accountid/contacts/search: what it sends and what it answers", async () => {
    const out = await findContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: 1, name: "Ana", email: "ana@example.com", phone: "+5511999999999", identifier: "u1", customAttributes: { plan: "pro" }, createdAt: "2026-02-02T02:40:00.000Z" } ], total: 1, more: false } as any);
    fits(out, findContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/contacts/search");
    expect(Object.fromEntries(req.query)).toEqual({ q: "ana@example.com", page: "1" });
  });
});

describe("chatwoot/update-contact@1", () => {
  const input = { contactId: 1, name: "Ana" };

  test("PUT /api/v1/accounts/fake-chatwoot-accountid/contacts/1: what it sends and what it answers", async () => {
    const out = await updateContact(input as any, ctx());
    expect(out).toEqual({ contact: { id: 1, name: "Ana", email: "ana@example.com", phone: "+5511999999999", identifier: "u1", customAttributes: { plan: "pro" }, createdAt: "2026-02-02T02:40:00.000Z" } } as any);
    fits(out, updateContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/contacts/1");
    expect(req.body).toEqual({ name: "Ana" });
  });
});

describe("chatwoot/create-conversation@1", () => {
  const input = { contactId: 1, inboxId: 1, message: "Olá" };

  test("POST /api/v1/accounts/fake-chatwoot-accountid/conversations: what it sends and what it answers", async () => {
    const out = await createConversation(input as any, ctx());
    expect(out).toEqual({ status: "created", conversationId: 7 } as any);
    fits(out, createConversationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/conversations");
    expect(req.body).toEqual({ contact_id: 1, inbox_id: 1, message: { content: "Olá" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createConversation(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createConversationContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("chatwoot/send-message@1", () => {
  const input = { conversationId: 7, text: "Olá", private: true };

  test("POST /api/v1/accounts/fake-chatwoot-accountid/conversations/7/messages: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: 3 } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/conversations/7/messages");
    expect(req.body).toEqual({ content: "Olá", private: true });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("chatwoot/list-messages@1", () => {
  const input = { conversationId: 7, before: 9 };

  test("GET /api/v1/accounts/fake-chatwoot-accountid/conversations/7/messages: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: 3, kind: "incoming", text: "Oi", private: false, senderName: "Ana", files: [ "https://example.com/a.png" ], at: "2026-02-02T02:40:00.000Z" } ] } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/conversations/7/messages");
    expect(Object.fromEntries(req.query)).toEqual({ before: "9" });
  });
});

describe("chatwoot/list-conversations@1", () => {
  const input = { status: "all", labels: [ "vip" ], page: 1 };

  test("GET /api/v1/accounts/fake-chatwoot-accountid/conversations: what it sends and what it answers", async () => {
    const out = await listConversations(input as any, ctx());
    expect(out).toEqual({ conversations: [ { id: 7, status: "open", inboxId: 1, contactId: 1, contactName: "Ana", assigneeId: 2, labels: [ "vip" ], unread: 1, updatedAt: "2026-02-02T02:40:00.000Z" } ], total: 1 } as any);
    fits(out, listConversationsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/conversations");
    expect(Object.fromEntries(req.query)).toEqual({ status: "all", "labels[]": "vip", page: "1" });
  });
});

describe("chatwoot/set-status@1", () => {
  const input = { conversationId: 7, status: "resolved" };

  test("POST /api/v1/accounts/fake-chatwoot-accountid/conversations/7/toggle_status: what it sends and what it answers", async () => {
    const out = await setStatus(input as any, ctx());
    expect(out).toEqual({ status: "resolved" } as any);
    fits(out, setStatusContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/conversations/7/toggle_status");
    expect(req.body).toEqual({ status: "resolved" });
  });
});

describe("chatwoot/set-labels@1", () => {
  const input = { conversationId: 7, labels: [ "vip" ] };

  test("POST /api/v1/accounts/fake-chatwoot-accountid/conversations/7/labels: what it sends and what it answers", async () => {
    const out = await setLabels(input as any, ctx());
    expect(out).toEqual({ labels: [ "vip" ] } as any);
    fits(out, setLabelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/conversations/7/labels");
    expect(req.body).toEqual({ labels: [ "vip" ] });
  });
});

describe("chatwoot/assign-conversation@1", () => {
  const input = { conversationId: 7, assigneeId: 2 };

  test("POST /api/v1/accounts/fake-chatwoot-accountid/conversations/7/assignments: what it sends and what it answers", async () => {
    const out = await assignConversation(input as any, ctx());
    expect(out).toEqual({ assigned: true } as any);
    fits(out, assignConversationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/accounts/fake-chatwoot-accountid/conversations/7/assignments");
    expect(req.body).toEqual({ assignee_id: 2 });
  });
});

describe("chatwoot/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { chatwoot: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha256=84a6f91758d4d0020d226d727703cb64a200957781975ae3883eab07a4bcd1ef","timestamp":"1770000000","body":"{\"event\":\"message_created\",\"id\":3,\"content\":\"Oi\",\"message_type\":\"incoming\",\"private\":false,\"created_at\":\"2026-01-01T00:00:00Z\",\"account\":{\"id\":1},\"inbox\":{\"id\":1},\"conversation\":{\"id\":7,\"status\":\"open\"},\"sender\":{\"id\":1,\"name\":\"Ana\",\"email\":\"ana@example.com\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"event":"message_created","conversationId":7,"messageId":3,"kind":"incoming","private":false,"text":"Oi","senderName":"Ana","data":{"event":"message_created","id":3,"content":"Oi","message_type":"incoming","private":false,"created_at":"2026-01-01T00:00:00Z","account":{"id":1},"inbox":{"id":1},"conversation":{"id":7,"status":"open"},"sender":{"id":1,"name":"Ana","email":"ana@example.com"}}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature, an old one: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
    expect(await code({}, hookCtx({ now: 1770000605000 }))).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createContact, { name: "Ana", email: "ana@example.com", phone: "+5511999999999", identifier: "u1", customAttributes: { plan: "pro" }, inboxId: 1 }, createContactContract, "/api/v1/accounts/fake-chatwoot-accountid/contacts"],
  [findContacts, { query: "ana@example.com" }, findContactsContract, "/api/v1/accounts/fake-chatwoot-accountid/contacts/search"],
  [updateContact, { contactId: 1, name: "Ana" }, updateContactContract, "/api/v1/accounts/fake-chatwoot-accountid/contacts/1"],
  [createConversation, { contactId: 1, inboxId: 1, message: "Olá" }, createConversationContract, "/api/v1/accounts/fake-chatwoot-accountid/conversations"],
  [sendMessage, { conversationId: 7, text: "Olá", private: true }, sendMessageContract, "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/messages"],
  [listMessages, { conversationId: 7, before: 9 }, listMessagesContract, "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/messages"],
  [listConversations, { status: "all", labels: [ "vip" ], page: 1 }, listConversationsContract, "/api/v1/accounts/fake-chatwoot-accountid/conversations"],
  [setStatus, { conversationId: 7, status: "resolved" }, setStatusContract, "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/toggle_status"],
  [setLabels, { conversationId: 7, labels: [ "vip" ] }, setLabelsContract, "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/labels"],
  [assignConversation, { conversationId: 7, assigneeId: 2 }, assignConversationContract, "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/assignments"],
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
    const e: any = await run(input, ctx({ connections: { chatwoot: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
