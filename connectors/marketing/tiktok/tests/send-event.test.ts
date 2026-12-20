// tiktok/send-event@1 against the fake Events API 2.0: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { FAKE_PIXEL, FAKE_REQUEST_ID, FAKE_TOKEN, SLOW_PIXEL, startFakeTiktok, tiktok } from "../fake/server";
import contract from "../nodes/v1/tiktok/send-event/send-event.contract.json";
import execute from "../nodes/v1/tiktok/send-event/send-event";

const fake = startFakeTiktok();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const conn = (over: Record<string, unknown> = {}) => ({ tiktok: { pixelCode: FAKE_PIXEL, accessToken: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:tt", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const sale = {
  event: "purchase",
  eventId: "order-42",
  valueCents: 12990,
  currency: "BRL",
  eventTime: 1_766_000_000,
  eventSourceUrl: "https://shop.example/checkout/done",
  user: { email: " Ana@Example.COM ", phone: "+55 (11) 98765-4321", ip: "203.0.113.9", userAgent: "Mozilla/5.0 test", externalId: "u-1" },
  click: { ttclid: "E.C.P.abc", fbclid: "ignored", gclid: "ignored" },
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

test("sends one CompletePayment with hashed user data, ttclid and value in units; the token only in Access-Token", async () => {
  const out = await execute(sale, ctx());
  expect(out).toEqual({ accepted: true, provider: "tiktok", eventName: "CompletePayment", requestId: FAKE_REQUEST_ID });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.method).toBe("POST");
  expect(r.path).toBe("/open_api/v1.3/event/track/");
  expect(r.query.toString()).toBe("");
  expect(r.headers.get("access-token")).toBe(FAKE_TOKEN);
  expect(r.body).toEqual({
    event_source: "web",
    event_source_id: FAKE_PIXEL,
    data: [
      {
        event: "CompletePayment",
        event_time: 1_766_000_000,
        event_id: "order-42",
        user: {
          email: sha("ana@example.com"),
          phone: sha("+5511987654321"),
          external_id: sha("u-1"),
          ttclid: "E.C.P.abc",
          ip: "203.0.113.9",
          user_agent: "Mozilla/5.0 test",
        },
        properties: { value: 129.9, currency: "BRL" },
        page: { url: "https://shop.example/checkout/done" },
      },
    ],
  });
});

test("already-hashed values pass through lowercased; a name outside the common list goes as given", async () => {
  const H = sha("x").toUpperCase();
  await execute({ event: "ClickButton", eventId: "c1", user: { emailHash: H, phoneHash: sha("y"), ttp: "ttp-cookie" } }, ctx());
  const d = fake.requests[0]!.body.data[0];
  expect(d.event).toBe("ClickButton");
  expect(d.user).toEqual({ email: H.toLowerCase(), phone: sha("y"), ttp: "ttp-cookie" });
  expect(d.properties).toBeUndefined();
  expect(d.page).toBeUndefined();
});

test("testEventCode from the connection, the input's wins", async () => {
  await execute({ event: "lead", eventId: "l1" }, ctx({ connections: conn({ testEventCode: "TEST1" }) }));
  expect(fake.requests[0]!.body).toMatchObject({ test_event_code: "TEST1", data: [{ event: "SubmitForm" }] });
  await execute({ event: "lead", eventId: "l1", testEventCode: "TEST2" }, ctx({ connections: conn({ testEventCode: "TEST1" }) }));
  expect(fake.requests[1]!.body.test_event_code).toBe("TEST2");
});

test("sending twice is safe: a replayed step sends again with the same event_id, which TikTok dedupes", async () => {
  await execute(sale, ctx());
  expect((await execute(sale, ctx({ stepStarts: 2, attempt: 2 }))).accepted).toBe(true);
  expect(fake.requests.map((r) => r.body.data[0].event_id)).toEqual(["order-42", "order-42"]);
});

test("null optional fields (an absent ${request.body.x}) count as not given", async () => {
  await execute({ event: "purchase", eventId: "n1", valueCents: null, currency: null, user: { email: null }, click: { ttclid: null } } as any, ctx());
  expect(fake.requests[0]!.body.data[0].user).toEqual({});
});

describe("errors", () => {
  test("valueCents without currency: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ event: "purchase", eventId: "x", valueCents: 10 }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
  test("a malformed phoneHash: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ event: "purchase", eventId: "x", user: { phoneHash: "123" } }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
  test("no accessToken or pixelCode in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute(sale, ctx({ connections: { tiktok: { pixelCode: FAKE_PIXEL } } })))).code).toBe("unauthorized");
    expect((await failure(execute(sale, ctx({ connections: { tiktok: { accessToken: FAKE_TOKEN } } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });
  test("a wrong token (40105): unauthorized, the message does not carry the token", async () => {
    const e = await failure(execute(sale, ctx({ connections: conn({ accessToken: "wrong-secret-token-value" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-secret-token-value");
  });
  test("an unknown pixel (40002): invalid_input, in TikTok's words", async () => {
    const e = await failure(execute(sale, ctx({ connections: conn({ pixelCode: "CNOPE" }) })));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("does not exist");
  });
  test("no permission (40001): forbidden", async () => {
    fake.script({ path: "/open_api/v1.3/event/track/", body: { code: 40001, message: "No permission to operate pixel", request_id: "r" } });
    expect((await failure(execute(sale, ctx()))).code).toBe("forbidden");
  });
  test("too many requests (40100 or HTTP 429): rate_limited", async () => {
    fake.script({ path: "/open_api/v1.3/event/track/", body: { code: 40100, message: "Requests made too frequently", request_id: "r" } });
    expect((await failure(execute(sale, ctx()))).code).toBe("rate_limited");
    fake.script({ path: "/open_api/v1.3/event/track/", status: 429 });
    expect((await failure(execute(sale, ctx()))).code).toBe("rate_limited");
  });
  test("a TikTok-side failure (code 5xxxx or HTTP 5xx): upstream_unavailable", async () => {
    fake.script({ path: "/open_api/v1.3/event/track/", body: { code: 50000, message: "System error", request_id: "r" } });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
    fake.script({ path: "/open_api/v1.3/event/track/", status: 503 });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/open_api/v1.3/event/track/", drop: true });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })))).code).toBe("upstream_unavailable");
  });
  test("no answer in time: timeout", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ pixelCode: SLOW_PIXEL, timeoutMs: 100 }) })))).code).toBe("timeout");
  });
  test("tiktok() builds the Business API shape", async () => expect(await tiktok(0, "OK").json()).toMatchObject({ code: 0 }));
});
