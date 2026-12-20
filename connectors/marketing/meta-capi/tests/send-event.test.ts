// meta-capi/send-event@1 against the fake Conversions API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { FAKE_PIXEL, FAKE_TOKEN, FAKE_TRACE, SLOW_PIXEL, UNKNOWN_PIXEL, graphError, startFakeMeta } from "../fake/server";
import contract from "../nodes/v1/meta-capi/send-event/send-event.contract.json";
import execute from "../nodes/v1/meta-capi/send-event/send-event";

const fake = startFakeMeta();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const conn = (over: Record<string, unknown> = {}) => ({ metaCapi: { pixelId: FAKE_PIXEL, accessToken: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:meta", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const sale = {
  event: "purchase",
  eventId: "order-42",
  valueCents: 12990,
  currency: "BRL",
  eventTime: 1_766_000_000,
  eventSourceUrl: "https://shop.example/checkout/done",
  user: { email: "  Ana@Example.COM ", phone: "+55 (11) 98765-4321", ip: "203.0.113.9", userAgent: "Mozilla/5.0 test" },
  click: { fbclid: "IwAR-abc" },
};

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}
function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("sends one Purchase with hashed user data, fbc from fbclid, value in units; the token only in the body", async () => {
  const out = await execute(sale, ctx());
  expect(out).toEqual({ accepted: true, provider: "meta", eventName: "Purchase", eventsReceived: 1, fbtraceId: FAKE_TRACE });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.method).toBe("POST");
  expect(r.path).toBe(`/v26.0/${FAKE_PIXEL}/events`);
  expect(r.query.toString()).toBe("");
  expect(r.body).toEqual({
    access_token: FAKE_TOKEN,
    data: [
      {
        event_name: "Purchase",
        event_time: 1_766_000_000,
        event_id: "order-42",
        action_source: "website",
        event_source_url: "https://shop.example/checkout/done",
        user_data: {
          em: [sha("ana@example.com")],
          ph: [sha("5511987654321")],
          client_ip_address: "203.0.113.9",
          client_user_agent: "Mozilla/5.0 test",
          fbc: "fb.1.1766000000000.IwAR-abc",
        },
        custom_data: { value: 129.9, currency: "BRL" },
      },
    ],
  });
});

test("already-hashed emailHash/phoneHash pass through, lowercased; fbc and fbp cookies win over fbclid", async () => {
  const H = sha("x").toUpperCase();
  await execute({ event: "Lead", eventId: "l1", user: { emailHash: H, phoneHash: sha("y"), externalId: "u-9" }, click: { fbclid: "zzz", fbc: "fb.1.1.cookie", fbp: "fb.1.2.3" } }, ctx());
  const d = fake.requests[0]!.body.data[0];
  expect(d.event_name).toBe("Lead");
  expect(d.user_data).toEqual({ em: [H.toLowerCase()], ph: [sha("y")], external_id: [sha("u-9")], fbc: "fb.1.1.cookie", fbp: "fb.1.2.3" });
  expect(d.custom_data).toBeUndefined();
  expect(typeof d.event_time).toBe("number");
});

test("a name outside the common list is sent as given; testEventCode from the connection, the input's wins", async () => {
  await execute({ event: "StartTrial", eventId: "t1" }, ctx({ connections: conn({ testEventCode: "TEST1" }) }));
  expect(fake.requests[0]!.body).toMatchObject({ test_event_code: "TEST1", data: [{ event_name: "StartTrial" }] });
  await execute({ event: "StartTrial", eventId: "t1", testEventCode: "TEST2" }, ctx({ connections: conn({ testEventCode: "TEST1" }) }));
  expect(fake.requests[1]!.body.test_event_code).toBe("TEST2");
});

test("sending twice is safe: a replayed step sends again with the same event_id, which Meta dedupes", async () => {
  await execute(sale, ctx());
  const out = await execute(sale, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out.accepted).toBe(true);
  expect(fake.requests.map((r) => r.body.data[0].event_id)).toEqual(["order-42", "order-42"]);
});

test("null optional fields (an absent ${request.body.x}) count as not given", async () => {
  const out = await execute({ event: "purchase", eventId: "n1", valueCents: null, currency: null, user: { email: null, ip: null }, click: null } as any, ctx());
  expect(out.accepted).toBe(true);
  const d = fake.requests[0]!.body.data[0];
  expect(d.user_data).toEqual({});
  expect(d.custom_data).toBeUndefined();
});

test("apiVersion from the connection", async () => {
  await execute({ event: "purchase", eventId: "v" , valueCents: 1, currency: "USD" }, ctx({ connections: conn({ apiVersion: "v25.0" }) }));
  expect(fake.requests[0]!.path).toBe(`/v25.0/${FAKE_PIXEL}/events`);
});

describe("errors", () => {
  test("valueCents without currency: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ event: "purchase", eventId: "x", valueCents: 10 }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
  test("a malformed emailHash: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ event: "purchase", eventId: "x", user: { emailHash: "nothex" } }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
  test("no accessToken or pixelId in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute(sale, ctx({ connections: { metaCapi: { pixelId: FAKE_PIXEL } } })))).code).toBe("unauthorized");
    expect((await failure(execute(sale, ctx({ connections: { metaCapi: { accessToken: FAKE_TOKEN } } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });
  test("a wrong token (code 190): unauthorized, the message does not carry the token", async () => {
    const e = await failure(execute(sale, ctx({ connections: conn({ accessToken: "wrong-secret-token-value" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-secret-token-value");
  });
  test("an unknown pixel (code 100, subcode 33): not_found", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ pixelId: UNKNOWN_PIXEL }) })))).code).toBe("not_found");
  });
  test("Meta refuses a parameter (code 100): invalid_input, in Meta's words", async () => {
    fake.script({ path: "/*/*/events", body: { error: { message: "Invalid parameter", code: 100, error_user_msg: "event_time too old" } }, status: 400 });
    const e = await failure(execute(sale, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("event_time too old");
  });
  test("a permission error (code 200): forbidden", async () => {
    fake.script({ path: "/*/*/events", status: 403, body: { error: { message: "Permissions error", code: 200 } } });
    expect((await failure(execute(sale, ctx()))).code).toBe("forbidden");
  });
  test("throttled (code 17 or HTTP 429): rate_limited", async () => {
    fake.script({ path: "/*/*/events", status: 400, body: { error: { message: "User request limit reached", code: 17 } } });
    expect((await failure(execute(sale, ctx()))).code).toBe("rate_limited");
    fake.script({ path: "/*/*/events", status: 429 });
    expect((await failure(execute(sale, ctx()))).code).toBe("rate_limited");
  });
  test("a 5xx or a transient Graph error: upstream_unavailable", async () => {
    fake.script({ path: "/*/*/events", status: 500 });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
    fake.script({ path: "/*/*/events", status: 400, body: { error: { message: "An unexpected error has occurred", code: 2, is_transient: true } } });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/*/*/events", drop: true });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })))).code).toBe("upstream_unavailable");
  });
  test("no answer in time: timeout", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ pixelId: SLOW_PIXEL, timeoutMs: 100 }) })))).code).toBe("timeout");
  });
  test("graphError builds Graph's shape", () => expect(graphError(1, "x").status).toBe(400));
});
