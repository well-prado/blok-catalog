// The zammad nodes against the fake Zammad: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createTicket from "../nodes/v1/zammad/create-ticket/create-ticket";
import createTicketContract from "../nodes/v1/zammad/create-ticket/create-ticket.contract.json";
import updateTicket from "../nodes/v1/zammad/update-ticket/update-ticket";
import updateTicketContract from "../nodes/v1/zammad/update-ticket/update-ticket.contract.json";
import getTicket from "../nodes/v1/zammad/get-ticket/get-ticket";
import getTicketContract from "../nodes/v1/zammad/get-ticket/get-ticket.contract.json";
import addArticle from "../nodes/v1/zammad/add-article/add-article";
import addArticleContract from "../nodes/v1/zammad/add-article/add-article.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-zammad-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { zammad: { ...conn, url: fake.url } },
  ...over,
});

describe("zammad/create-ticket@1", () => {
  const input = { title: "Help me!", group: "Users", customer: "ada@example.com", body: "It broke", fromCustomer: true };

  test("POST /api/v1/tickets: what it sends and what it answers", async () => {
    const out = await createTicket(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 5, number: "96005" } as any);
    fits(out, createTicketContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/tickets");
    expect(req.body).toEqual({ title: "Help me!", group: "Users", customer: "ada@example.com", article: { subject: "Help me!", body: "It broke", type: "note", content_type: "text/plain", internal: false, sender: "Customer" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createTicket(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createTicketContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("zammad/update-ticket@1", () => {
  const input = { ticketId: 5, state: "closed" };

  test("PUT /api/v1/tickets/5: what it sends and what it answers", async () => {
    const out = await updateTicket(input as any, ctx());
    expect(out).toEqual({ id: 5, number: "96005", title: "Help me!", stateId: 1, priorityId: 2, customerId: 9, ownerId: 1, updatedAt: "2026-12-24T10:00:00Z" } as any);
    fits(out, updateTicketContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/v1/tickets/5");
    expect(req.body).toEqual({ state: "closed" });
  });
});

describe("zammad/get-ticket@1", () => {
  const input = { ticketId: 5 };

  test("GET /api/v1/tickets/5: what it sends and what it answers", async () => {
    const out = await getTicket(input as any, ctx());
    expect(out).toEqual({ ticket: { id: 5, number: "96005", title: "Help me!", stateId: 1, priorityId: 2, customerId: 9, ownerId: 1, updatedAt: "2026-12-24T10:00:00Z" }, messages: [ { id: 9, from: "Ada", sender: "Customer", kind: "note", body: "It broke", contentType: "text/plain", internal: false, createdAt: "2026-12-24T10:00:00Z" } ] } as any);
    fits(out, getTicketContract.output);
    const req = fake.requests[0]!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/tickets/5");
  });
});

describe("zammad/add-article@1", () => {
  const input = { ticketId: 5, body: "Looking into it" };

  test("POST /api/v1/ticket_articles: what it sends and what it answers", async () => {
    const out = await addArticle(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 37 } as any);
    fits(out, addArticleContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/ticket_articles");
    expect(req.body).toEqual({ ticket_id: 5, body: "Looking into it", content_type: "text/plain", type: "note", internal: true });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addArticle(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addArticleContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createTicket, { title: "Help me!", group: "Users", customer: "ada@example.com", body: "It broke", fromCustomer: true }, createTicketContract, "/api/v1/tickets"],
  [updateTicket, { ticketId: 5, state: "closed" }, updateTicketContract, "/api/v1/tickets/5"],
  [getTicket, { ticketId: 5 }, getTicketContract, "/api/v1/tickets/5"],
  [addArticle, { ticketId: 5, body: "Looking into it" }, addArticleContract, "/api/v1/ticket_articles"],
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
    const e: any = await run(input, ctx({ connections: { zammad: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
