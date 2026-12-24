// The freshdesk nodes against the fake Freshdesk: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createTicket from "../nodes/v1/freshdesk/create-ticket/create-ticket";
import createTicketContract from "../nodes/v1/freshdesk/create-ticket/create-ticket.contract.json";
import replyTicket from "../nodes/v1/freshdesk/reply-ticket/reply-ticket";
import replyTicketContract from "../nodes/v1/freshdesk/reply-ticket/reply-ticket.contract.json";
import updateTicket from "../nodes/v1/freshdesk/update-ticket/update-ticket";
import updateTicketContract from "../nodes/v1/freshdesk/update-ticket/update-ticket.contract.json";
import listTickets from "../nodes/v1/freshdesk/list-tickets/list-tickets";
import listTicketsContract from "../nodes/v1/freshdesk/list-tickets/list-tickets.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { domain: "fake-freshdesk-domain", apiKey: "fake-freshdesk-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { freshdesk: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("freshdesk/create-ticket@1", () => {
  const input = { email: "ada@example.com", subject: "Help", html: "<p>It broke</p>" };

  test("POST /api/v2/tickets: what it sends and what it answers", async () => {
    const out = await createTicket(input as any, ctx());
    expect(out).toEqual({ status: "created", ticket: { id: "7", subject: "Help", status: "open", priority: "low", requesterId: "9", updatedAt: "2026-01-01T00:00:00Z" } } as any);
    fits(out, createTicketContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/tickets");
    expect(req.body).toEqual({ email: "ada@example.com", subject: "Help", description: "<p>It broke</p>", status: 2, priority: 1 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTicket(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTicketContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("freshdesk/reply-ticket@1", () => {
  const input = { ticketId: "7", html: "Fixed" };

  test("POST /api/v2/tickets/7/reply: what it sends and what it answers", async () => {
    const out = await replyTicket(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "5" } as any);
    fits(out, replyTicketContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v2/tickets/7/reply");
    expect(req.body).toEqual({ body: "Fixed" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await replyTicket(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, replyTicketContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("freshdesk/update-ticket@1", () => {
  const input = { ticketId: "7", status: "resolved" };

  test("PUT /api/v2/tickets/7: what it sends and what it answers", async () => {
    const out = await updateTicket(input as any, ctx());
    expect(out).toEqual({ ticket: { id: "7", subject: "Help", status: "resolved", priority: "low", requesterId: "9", updatedAt: "2026-01-01T00:00:00Z" } } as any);
    fits(out, updateTicketContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/v2/tickets/7");
    expect(req.body).toEqual({ status: 4 });
  });
});

describe("freshdesk/list-tickets@1", () => {
  const input = {};

  test("GET /api/v2/tickets: what it sends and what it answers", async () => {
    const out = await listTickets(input as any, ctx());
    expect(out).toEqual({ tickets: [ { id: "7", subject: "Help", status: "open", priority: "low", requesterId: "9", updatedAt: "2026-01-01T00:00:00Z" } ], more: true } as any);
    fits(out, listTicketsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v2/tickets");
    expect(Object.fromEntries(req.query)).toEqual({ per_page: "30", order_by: "updated_at", order_type: "desc" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createTicket, { email: "ada@example.com", subject: "Help", html: "<p>It broke</p>" }, createTicketContract, "/api/v2/tickets"],
  [replyTicket, { ticketId: "7", html: "Fixed" }, replyTicketContract, "/api/v2/tickets/7/reply"],
  [updateTicket, { ticketId: "7", status: "resolved" }, updateTicketContract, "/api/v2/tickets/7"],
  [listTickets, {}, listTicketsContract, "/api/v2/tickets"],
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
    const e: any = await run(input, ctx({ connections: { freshdesk: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
