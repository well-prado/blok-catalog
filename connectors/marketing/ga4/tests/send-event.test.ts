// ga4/send-event@1 against the fake Measurement Protocol: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { FAKE_MEASUREMENT, FAKE_SECRET, SLOW_MEASUREMENT, startFakeGa4, validate } from "../fake/server";
import contract from "../nodes/v1/ga4/send-event/send-event.contract.json";
import execute from "../nodes/v1/ga4/send-event/send-event";

const fake = startFakeGa4();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const conn = (over: Record<string, unknown> = {}) => ({ ga4: { measurementId: FAKE_MEASUREMENT, apiSecret: FAKE_SECRET, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:ga4", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const sale = {
  event: "purchase",
  eventId: "order-42",
  valueCents: 12990,
  currency: "BRL",
  eventTime: 1_766_000_000,
  clientId: "123.456",
  userId: "u-1",
  user: { email: " Ana.Silva@Gmail.com ", phone: "+55 (11) 98765-4321", ip: "203.0.113.9", userAgent: "Mozilla/5.0 test" },
  click: { gclid: "ignored" },
};

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_SECRET);
  return e as Error & { code: string };
}
function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("sends one purchase to /mp/collect: value in units, transaction_id = eventId, hashed user data", async () => {
  const out = await execute(sale, ctx());
  expect(out).toEqual({ accepted: true, provider: "ga4", status: "sent", eventName: "purchase" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.method).toBe("POST");
  expect(r.path).toBe("/mp/collect");
  expect(Object.fromEntries(r.query)).toEqual({ measurement_id: FAKE_MEASUREMENT, api_secret: FAKE_SECRET });
  expect(r.body).toEqual({
    client_id: "123.456",
    user_id: "u-1",
    timestamp_micros: 1_766_000_000_000_000,
    ip_override: "203.0.113.9",
    user_agent: "Mozilla/5.0 test",
    user_data: { sha256_email_address: [sha("anasilva@gmail.com")], sha256_phone_number: [sha("+5511987654321")] },
    events: [{ name: "purchase", params: { transaction_id: "order-42", value: 129.9, currency: "BRL" } }],
  });
  expect(validate(r.body)).toEqual([]);
});

test("without clientId a stable client id is derived from eventId; a common name is mapped", async () => {
  await execute({ event: "lead", eventId: "e1" }, ctx());
  await execute({ event: "lead", eventId: "e1" }, ctx());
  const [a, b] = fake.requests.map((r) => r.body);
  expect(a.client_id).toMatch(/^\d+\.\d+$/);
  expect(a.client_id).toBe(b.client_id);
  expect(a.events[0].name).toBe("generate_lead");
  expect(a.user_data).toBeUndefined();
});

test("already-hashed values pass through lowercased; another name goes as given", async () => {
  const H = sha("x").toUpperCase();
  await execute({ event: "trial_started", eventId: "t1", user: { emailHash: H, phoneHash: sha("y") } }, ctx());
  expect(fake.requests[0]!.body).toMatchObject({ user_data: { sha256_email_address: [H.toLowerCase()], sha256_phone_number: [sha("y")] }, events: [{ name: "trial_started" }] });
});

test("validate: sends to /debug/mp/collect and answers GA4's validation messages", async () => {
  const ok = await execute({ ...sale, validate: true }, ctx());
  expect(ok).toEqual({ accepted: true, provider: "ga4", status: "validated", eventName: "purchase", validationMessages: [] });
  fitsContract(ok);
  fake.script({ path: "/debug/mp/collect", body: { validationMessages: [{ fieldPath: "events.params.items", description: "items is required", validationCode: "VALUE_REQUIRED" }] } });
  const bad = await execute({ ...sale, validate: true }, ctx());
  expect(bad).toMatchObject({ accepted: false, status: "validated", validationMessages: [{ fieldPath: "events.params.items", validationCode: "VALUE_REQUIRED" }] });
  expect(fake.requestsTo("/mp/collect")).toHaveLength(0);
  expect(fake.requestsTo("/debug/mp/collect")).toHaveLength(2);
});

test("a purchase is sent again on a replayed step: GA4 drops a repeated transaction_id", async () => {
  expect(await execute(sale, ctx({ stepStarts: 2, attempt: 2 }))).toMatchObject({ accepted: true, status: "sent" });
  expect(fake.requests).toHaveLength(1);
});

test("another event on a replayed step sends nothing and answers maybe_sent; outside a run it sends", async () => {
  const out = await execute({ event: "sign_up", eventId: "s1" }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ accepted: false, provider: "ga4", status: "maybe_sent", eventName: "sign_up" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
  expect(await execute({ event: "sign_up", eventId: "s1" }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
});

test("null optional fields (an absent ${request.body.x}) count as not given", async () => {
  await execute({ event: "purchase", eventId: "n1", valueCents: null, currency: null, clientId: null, user: { email: null }, click: null } as any, ctx());
  const b = fake.requests[0]!.body;
  expect(b.user_data).toBeUndefined();
  expect(b.events[0].params).toEqual({ transaction_id: "n1" });
});

describe("errors", () => {
  test("valueCents without currency: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ event: "purchase", eventId: "x", valueCents: 10 }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
  test("an event name GA4 would drop (bad characters, reserved prefix): invalid_input, nothing sent", async () => {
    expect((await failure(execute({ event: "Compra Feita!", eventId: "x" }, ctx()))).code).toBe("invalid_input");
    expect((await failure(execute({ event: "ga_custom", eventId: "x" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
  test("no apiSecret or measurementId in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute(sale, ctx({ connections: { ga4: { measurementId: FAKE_MEASUREMENT } } })))).code).toBe("unauthorized");
    expect((await failure(execute(sale, ctx({ connections: { ga4: { apiSecret: FAKE_SECRET } } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });
  test("HTTP 429: rate_limited", async () => {
    fake.script({ path: "/mp/collect", status: 429 });
    expect((await failure(execute(sale, ctx()))).code).toBe("rate_limited");
  });
  test("HTTP 403: unauthorized", async () => {
    fake.script({ path: "/mp/collect", status: 403 });
    expect((await failure(execute(sale, ctx()))).code).toBe("unauthorized");
  });
  test("another 4xx: invalid_input", async () => {
    fake.script({ path: "/mp/collect", status: 413 });
    expect((await failure(execute(sale, ctx()))).code).toBe("invalid_input");
  });
  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/mp/collect", status: 500 });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/mp/collect", drop: true });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable, the secret not in the message", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })))).code).toBe("upstream_unavailable");
  });
  test("no answer in time: timeout", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ measurementId: SLOW_MEASUREMENT, timeoutMs: 100 }) })))).code).toBe("timeout");
  });
});
