// The help-scout nodes against the fake Help Scout: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createConversation from "../nodes/v1/help-scout/create-conversation/create-conversation";
import createConversationContract from "../nodes/v1/help-scout/create-conversation/create-conversation.contract.json";
import reply from "../nodes/v1/help-scout/reply/reply";
import replyContract from "../nodes/v1/help-scout/reply/reply.contract.json";
import listConversations from "../nodes/v1/help-scout/list-conversations/list-conversations";
import listConversationsContract from "../nodes/v1/help-scout/list-conversations/list-conversations.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { appId: "fake-help-scout-appid", appSecret: "fake-help-scout-appsecret" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { helpscout: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("help-scout/create-conversation@1", () => {
  const input = { mailboxId: 85, subject: "Help", email: "ada@example.com", text: "It broke", tags: [ "vip" ] };

  test("POST /v2/conversations: what it sends and what it answers", async () => {
    const out = await createConversation(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "123" } as any);
    fits(out, createConversationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/conversations");
    expect(req.body).toEqual({ subject: "Help", mailboxId: 85, type: "email", status: "active", tags: [ "vip" ], customer: { email: "ada@example.com" }, threads: [ { type: "customer", customer: { email: "ada@example.com" }, text: "It broke" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createConversation(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createConversationContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("help-scout/reply@1", () => {
  const input = { conversationId: "123", text: "Fixed", customerId: 9, status: "closed" };

  test("POST /v2/conversations/123/reply: what it sends and what it answers", async () => {
    const out = await reply(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "567" } as any);
    fits(out, replyContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/conversations/123/reply");
    expect(req.body).toEqual({ customer: { id: 9 }, text: "Fixed", status: "closed" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await reply(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, replyContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("help-scout/list-conversations@1", () => {
  const input = { mailboxId: 85, status: "open" };

  test("GET /v2/conversations: what it sends and what it answers", async () => {
    const out = await listConversations(input as any, ctx());
    expect(out).toEqual({ conversations: [ { id: "10", number: 12, subject: "Help", status: "active", mailboxId: "85", customerEmail: "ada@example.com", tags: [ "vip" ], createdAt: "2026-01-01T00:00:00Z" } ], total: 1, pages: 1 } as any);
    fits(out, listConversationsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/conversations");
    expect(Object.fromEntries(req.query)).toEqual({ mailbox: "85", status: "open" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createConversation, { mailboxId: 85, subject: "Help", email: "ada@example.com", text: "It broke", tags: [ "vip" ] }, createConversationContract, "/v2/conversations"],
  [reply, { conversationId: "123", text: "Fixed", customerId: 9, status: "closed" }, replyContract, "/v2/conversations/123/reply"],
  [listConversations, { mailboxId: 85, status: "open" }, listConversationsContract, "/v2/conversations"],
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

  test("a wrong key, which comes as a 400: unauthorized", async () => {
    fake.script({ path, status: 400, body: { error_description: "Invalid client authentication", error: "invalid_client" }, times: 2 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("unauthorized");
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
    const e: any = await run(input, ctx({ connections: { helpscout: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
