// The zendesk nodes against the fake Zendesk: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/tickets";
import getTicket from "../nodes/v1/zendesk/get-ticket/get-ticket";
import getTicketContract from "../nodes/v1/zendesk/get-ticket/get-ticket.contract.json";
import searchTickets from "../nodes/v1/zendesk/search-tickets/search-tickets";
import searchTicketsContract from "../nodes/v1/zendesk/search-tickets/search-tickets.contract.json";
import updateTicket from "../nodes/v1/zendesk/update-ticket/update-ticket";
import updateTicketContract from "../nodes/v1/zendesk/update-ticket/update-ticket.contract.json";
import listComments from "../nodes/v1/zendesk/list-comments/list-comments";
import listCommentsContract from "../nodes/v1/zendesk/list-comments/list-comments.contract.json";
import upsertUser from "../nodes/v1/zendesk/upsert-user/upsert-user";
import upsertUserContract from "../nodes/v1/zendesk/upsert-user/upsert-user.contract.json";
import verifyWebhook from "../nodes/v1/zendesk/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/zendesk/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./failures";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { subdomain: "acme", email: "fake-zendesk-email", apiToken: "fake-zendesk-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { zendesk: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("zendesk/get-ticket@1", () => {
  const input = { ticketId: 12 };

  test("GET /api/v2/tickets/12.json: what it sends and what it answers", async () => {
    const out = await getTicket(input as any, ctx());
    expect(out).toEqual({ ticketId: 12, subject: "Help", description: "It broke", status: "open", priority: null, type: null, requesterId: 5, assigneeId: null, groupId: 1, tags: [ "vip" ], createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", url: "https://acme.zendesk.com/agent/tickets/12" } as any);
    fits(out, getTicketContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/tickets/12.json");
  });
});

describe("zendesk/search-tickets@1", () => {
  const input = { query: "status<solved tags:vip" };

  test("GET /api/v2/search.json: what it sends and what it answers", async () => {
    const out = await searchTickets(input as any, ctx());
    expect(out).toEqual({ tickets: [ { ticketId: 12, subject: "Help", description: "It broke", status: "open", priority: null, type: null, requesterId: 5, assigneeId: null, groupId: 1, tags: [ "vip" ], createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", url: "https://acme.zendesk.com/agent/tickets/12" } ], total: 1, nextPage: null } as any);
    fits(out, searchTicketsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/search.json");
    expect(Object.fromEntries(req.query)).toEqual({ query: "type:ticket status<solved tags:vip", sort_by: "updated_at", sort_order: "desc", page: "1", per_page: "50" });
  });
});

describe("zendesk/update-ticket@1", () => {
  const input = { ticketId: 12, comment: "Fixed", status: "solved" };

  test("PUT /api/v2/tickets/12.json: what it sends and what it answers", async () => {
    const out = await updateTicket(input as any, ctx());
    expect(out).toEqual({ status: "updated", ticket: { ticketId: 12, subject: "Help", description: "It broke", status: "open", priority: null, type: null, requesterId: 5, assigneeId: null, groupId: 1, tags: [ "vip" ], createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", url: "https://acme.zendesk.com/agent/tickets/12" } } as any);
    fits(out, updateTicketContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/v2/tickets/12.json");
    expect(req.body).toEqual({ ticket: { comment: { body: "Fixed", public: true }, status: "solved" } });
  });

  test("a step that has started before sends nothing: maybe_updated", async () => {
    const out = await updateTicket(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_updated");
    fits(out, updateTicketContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("zendesk/list-comments@1", () => {
  const input = { ticketId: 12 };

  test("GET /api/v2/tickets/12/comments.json: what it sends and what it answers", async () => {
    const out = await listComments(input as any, ctx());
    expect(out).toEqual({ comments: [ { id: 1, authorId: 5, text: "It broke", html: "<p>It broke</p>", public: true, createdAt: "2026-12-01T00:00:00Z", attachments: [] } ], cursor: "abc" } as any);
    fits(out, listCommentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/tickets/12/comments.json");
    expect(Object.fromEntries(req.query)).toEqual({ "page[size]": "100" });
  });
});

describe("zendesk/upsert-user@1", () => {
  const input = { name: "Ana", email: "ana@example.com" };

  test("POST /api/v2/users/create_or_update.json: what it sends and what it answers", async () => {
    const out = await upsertUser(input as any, ctx());
    expect(out).toEqual({ userId: 5, email: "ana@example.com" } as any);
    fits(out, upsertUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/users/create_or_update.json");
    expect(req.body).toEqual({ user: { name: "Ana", email: "ana@example.com" } });
  });
});

describe("zendesk/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { zendesk: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"Ol9LVpwGswESELZti0X492nS5mjkMAR+EPE2uIsNXb4=","timestamp":"2026-02-02T02:40:00Z","body":"{\"id\":\"01H\",\"type\":\"zen:event-type:ticket.created\",\"detail\":{\"id\":\"12\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"zen:event-type:ticket.created","event":{"id":"01H","type":"zen:event-type:ticket.created","detail":{"id":"12"}}} as any);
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
  [getTicket, { ticketId: 12 }, getTicketContract, "/api/v2/tickets/12.json"],
  [searchTickets, { query: "status<solved tags:vip" }, searchTicketsContract, "/api/v2/search.json"],
  [updateTicket, { ticketId: 12, comment: "Fixed", status: "solved" }, updateTicketContract, "/api/v2/tickets/12.json"],
  [listComments, { ticketId: 12 }, listCommentsContract, "/api/v2/tickets/12/comments.json"],
  [upsertUser, { name: "Ana", email: "ana@example.com" }, upsertUserContract, "/api/v2/users/create_or_update.json"],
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
    const e: any = await run(input, ctx({ connections: { zendesk: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
