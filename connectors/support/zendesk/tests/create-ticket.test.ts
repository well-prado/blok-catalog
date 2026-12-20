// zendesk/create-ticket@1 against the fake Zendesk: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_EMAIL, FAKE_OAUTH, FAKE_TOKEN, startFakeZendesk } from "../fake/server";
import contract from "../nodes/v1/zendesk/create-ticket/create-ticket.contract.json";
import execute from "../nodes/v1/zendesk/create-ticket/create-ticket";
import { failure, fits } from "./contract";

const fake = startFakeZendesk();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

let n = 0;
const conn = (over: Record<string, unknown> = {}) => ({ zendesk: { subdomain: "acme", email: FAKE_EMAIL, apiToken: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: `run_1:ticket:${++n}`, attempt: 1, stepStarts: 1, connections: conn(), ...over });
const ticket = { subject: "Order 1042 did not arrive", body: "Hello, my order did not arrive." };
const fails = (p: Promise<unknown>) => failure(p, contract, FAKE_TOKEN, FAKE_OAUTH);

test("opens the ticket with the step key as Idempotency-Key and Basic email/token auth", async () => {
  const c = ctx();
  const out = await execute(
    { ...ticket, requester: { email: "ana@example.com", name: "Ana" }, priority: "high", type: "incident", tags: ["order"], externalId: "order-1042" },
    c,
  );
  expect(out).toEqual({ status: "created", ticketId: 35436, ticketStatus: "new", url: `${fake.url}/agent/tickets/35436`, replayed: false });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.method).toBe("POST");
  expect(r.path).toBe("/api/v2/tickets.json");
  expect(r.headers.get("idempotency-key")).toBe(c.stepKey);
  expect(r.headers.get("authorization")).toBe(`Basic ${btoa(`${FAKE_EMAIL}/token:${FAKE_TOKEN}`)}`);
  expect(r.body).toEqual({
    ticket: {
      subject: ticket.subject,
      comment: { body: ticket.body },
      requester: { email: "ana@example.com", name: "Ana" },
      priority: "high",
      type: "incident",
      tags: ["order"],
      external_id: "order-1042",
    },
  });
});

test("a replayed step gets the same ticket back, marked replayed, and Zendesk opens no second one", async () => {
  const c = ctx();
  const first = await execute(ticket, c);
  const again = await execute(ticket, { ...c, attempt: 2, stepStarts: 2 });
  expect(again).toEqual({ ...first, replayed: true });
});

test("htmlBody is sent as html_body; an OAuth token goes as Bearer", async () => {
  await execute({ subject: "x", htmlBody: "<p>hi</p>" }, ctx({ connections: { zendesk: { oauthToken: FAKE_OAUTH, apiBase: fake.url } } }));
  expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_OAUTH}`);
  expect(fake.requests[0]!.body.ticket.comment).toEqual({ html_body: "<p>hi</p>" });
});

test("outside a run (no step key) it sends no Idempotency-Key", async () => {
  await execute(ticket, ctx({ stepKey: null, stepStarts: null }));
  expect(fake.requests[0]!.headers.has("idempotency-key")).toBe(false);
});

describe("configuration errors: no code, nothing sent", () => {
  for (const [what, zendesk] of [
    ["no credentials", { subdomain: "acme" }],
    ["email without apiToken", { subdomain: "acme", email: FAKE_EMAIL }],
    ["no subdomain nor apiBase", { email: FAKE_EMAIL, apiToken: FAKE_TOKEN }],
  ] as const)
    test(what, async () => {
      const e: any = await execute(ticket, ctx({ connections: { zendesk } })).catch((e) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
      expect(String(e.message)).not.toContain(FAKE_TOKEN);
      expect(fake.requests).toHaveLength(0);
    });
});

describe("errors", () => {
  test("no comment: invalid_input before any call", async () => {
    expect((await fails(execute({ subject: "x" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("422 RecordInvalid: invalid_input with Zendesk's details", async () => {
    fake.script({ path: "/api/v2/tickets.json", status: 422, body: { error: "RecordInvalid", description: "Record validation errors", details: { requester: [{ description: "Requester: Email is invalid" }] } } });
    const e = await fails(execute(ticket, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("Requester: Email is invalid");
  });

  test("a wrong token: unauthorized, and the message carries no token", async () => {
    const e = await fails(execute(ticket, ctx({ connections: conn({ apiToken: "wrong-zendesk-token" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-zendesk-token");
  });

  test("403: forbidden", async () => {
    fake.script({ path: "/api/v2/tickets.json", status: 403, body: { error: "Forbidden", description: "You do not have access to this page." } });
    expect((await fails(execute(ticket, ctx()))).code).toBe("forbidden");
  });

  test("404 (no such account): not_found", async () => {
    fake.script({ path: "/api/v2/tickets.json", status: 404, body: { error: { title: "No help desk at acme.zendesk.com", message: "There is no help desk configured at this address." } } });
    expect((await fails(execute(ticket, ctx()))).code).toBe("not_found");
  });

  test("the step key reused with another ticket: conflict", async () => {
    const c = ctx();
    await execute(ticket, c);
    const e = await fails(execute({ ...ticket, subject: "another" }, c));
    expect(e.code).toBe("conflict");
  });

  test("429: rate_limited with Retry-After", async () => {
    fake.script({ path: "/api/v2/tickets.json", status: 429, body: { error: "TooManyRequests", description: "Rate limit exceeded" } });
    const e = await fails(execute(ticket, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/api/v2/tickets.json", status: 503 });
    expect((await fails(execute(ticket, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/api/v2/tickets.json", drop: true });
    expect((await fails(execute(ticket, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, nothing was sent", async () => {
    const e = await fails(execute(ticket, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("nothing was sent");
  });
});
