// google-ads/upload-conversion@1 against the fake Google Ads API and token endpoint: one test per promised behaviour.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { BAD_CLICK, FAKE, SLOW_CUSTOMER, UNKNOWN_CLICK, adsError, startFakeGoogleAds } from "../fake/server";
import contract from "../nodes/v1/google-ads/upload-conversion/upload-conversion.contract.json";
import execute from "../nodes/v1/google-ads/upload-conversion/upload-conversion";

const fake = startFakeGoogleAds();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.forget();
});

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const SECRETS = [FAKE.developerToken, FAKE.clientSecret, FAKE.refreshToken, FAKE.accessToken];
const base = { developerToken: FAKE.developerToken, customerId: "123-456-7890", conversionAction: FAKE.conversionAction };
let n = 0; // a failing refresh-token test uses its own client id, so no token the node cached answers for it
const refreshConn = (over: Record<string, unknown> = {}) => ({ ...base, clientId: FAKE.clientId, clientSecret: FAKE.clientSecret, refreshToken: FAKE.refreshToken, apiBase: fake.url, ...over });
const conn = (over: Record<string, unknown> = {}) => ({ googleAds: { ...base, accessToken: FAKE.accessToken, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:gads", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const sale = {
  event: "purchase",
  eventId: "order-42",
  valueCents: 12990,
  currency: "BRL",
  eventTime: 1_766_000_000, // 2025-12-17 19:33:20 UTC
  user: { email: " Ana.Silva@Gmail.com ", phone: "+55 (11) 98765-4321", ip: "203.0.113.9" },
  click: { gclid: "Cj0KCQ-good", fbclid: "ignored" },
};

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const s of SECRETS) expect(String(e.message)).not.toContain(s);
  return e as Error & { code: string };
}
function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("uploads one click conversion with partialFailure, orderId = eventId, hashed identifiers and the headers Google asks", async () => {
  const out = await execute(sale, ctx({ connections: conn({ loginCustomerId: "999-000-1111" }) }));
  expect(out).toEqual({ accepted: true, provider: "google-ads", status: "sent", conversionAction: FAKE.conversionAction, conversionDateTime: "2025-12-17 19:33:20+00:00", jobId: "9001" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.method).toBe("POST");
  expect(r.path).toBe("/v26/customers/1234567890:uploadClickConversions");
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE.accessToken}`);
  expect(r.headers.get("developer-token")).toBe(FAKE.developerToken);
  expect(r.headers.get("login-customer-id")).toBe("9990001111");
  expect(r.body).toEqual({
    conversions: [
      {
        gclid: "Cj0KCQ-good",
        conversionAction: FAKE.conversionAction,
        conversionDateTime: "2025-12-17 19:33:20+00:00",
        conversionValue: 129.9,
        currencyCode: "BRL",
        orderId: "order-42",
        userIdentifiers: [{ hashedEmail: sha("anasilva@gmail.com") }, { hashedPhoneNumber: sha("+5511987654321") }],
      },
    ],
    partialFailure: true,
  });
});

test("gbraid when there is no gclid; the input's conversionAction wins; validateOnly is passed and answers validated", async () => {
  const other = "customers/1234567890/conversionActions/555";
  const out = await execute({ event: "lead", eventId: "l1", click: { gbraid: "gb-1" }, conversionAction: other, validateOnly: true }, ctx({ connections: conn({ conversionAction: "customers/1/conversionActions/1" }) }));
  expect(out).toMatchObject({ accepted: true, status: "validated" });
  const c = fake.requests[0]!.body;
  expect(c.validateOnly).toBe(true);
  expect(c.conversions[0]).toMatchObject({ gbraid: "gb-1", conversionAction: other });
  expect(c.conversions[0].gclid).toBeUndefined();
  expect(c.conversions[0].userIdentifiers).toBeUndefined();
});

test("sending twice is safe: the same click, time and action come back as accepted, status duplicate", async () => {
  await execute(sale, ctx());
  const again = await execute(sale, ctx({ stepStarts: 2, attempt: 2 }));
  expect(again).toMatchObject({ accepted: true, status: "duplicate" });
  fitsContract(again);
  expect(fake.requests).toHaveLength(2);
});

test("without eventTime a replayed step sends nothing and answers maybe_sent (its time would differ)", async () => {
  const { eventTime, ...noTime } = sale;
  const out = await execute(noTime, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ accepted: false, provider: "google-ads", status: "maybe_sent" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
  const first = await execute(noTime, ctx({ stepStarts: null, stepKey: null }));
  expect(first.status).toBe("sent");
  expect(first.conversionDateTime).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\+00:00$/);
});

test("OAuth refresh: trades the refresh token at <apiBase>/token once, then reuses the access token", async () => {
  const c = { googleAds: refreshConn() };
  await execute({ ...sale, eventId: `r${++n}` }, ctx({ connections: c }));
  await execute({ ...sale, eventId: `r${++n}`, eventTime: sale.eventTime + 1 }, ctx({ connections: c }));
  expect(fake.requestsTo("/token")).toHaveLength(1);
  const form = new URLSearchParams(fake.requestsTo("/token")[0]!.body);
  expect(Object.fromEntries(form)).toEqual({ grant_type: "refresh_token", client_id: FAKE.clientId, client_secret: FAKE.clientSecret, refresh_token: FAKE.refreshToken });
  const ads = fake.requests.filter((r) => r.path.includes(":upload"));
  expect(ads.map((r) => r.headers.get("authorization"))).toEqual([`Bearer ${FAKE.accessToken}-1`, `Bearer ${FAKE.accessToken}-1`]);
});

test("a 401 on a refreshed token drops it: the next attempt refreshes again", async () => {
  const c = { googleAds: refreshConn({ clientId: `c-401` }) };
  fake.script({ path: "/token", body: { access_token: `${FAKE.accessToken}-x`, expires_in: 3599 }, times: 2 });
  fake.script({ path: "/*/customers/*", status: 401, body: { error: { code: 401, status: "UNAUTHENTICATED", message: "expired" } } });
  expect((await failure(execute(sale, ctx({ connections: c })))).code).toBe("unauthorized");
  expect((await execute(sale, ctx({ connections: c }))).status).toBe("sent");
  expect(fake.requestsTo("/token")).toHaveLength(2);
});

test("null optional fields (an absent ${request.body.x}) count as not given", async () => {
  await execute({ event: "purchase", eventId: "n1", valueCents: null, currency: null, eventTime: sale.eventTime, user: { email: null }, click: { gclid: "g-1", gbraid: null } } as any, ctx());
  expect(fake.requests[0]!.body.conversions[0]).toEqual({ gclid: "g-1", conversionAction: FAKE.conversionAction, conversionDateTime: "2025-12-17 19:33:20+00:00", orderId: "n1" });
});

describe("errors", () => {
  test("no gclid, gbraid or wbraid: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ event: "purchase", eventId: "x" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
  test("valueCents without currency, or no conversionAction anywhere: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ ...sale, currency: undefined }, ctx()))).code).toBe("invalid_input");
    expect((await failure(execute(sale, ctx({ connections: conn({ conversionAction: undefined }) })))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
  test("no developerToken, or neither accessToken nor a refresh token: unauthorized, nothing sent", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ developerToken: undefined }) })))).code).toBe("unauthorized");
    expect((await failure(execute(sale, ctx({ connections: conn({ accessToken: undefined }) })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });
  test("a revoked refresh token (invalid_grant): unauthorized, no upload", async () => {
    const e = await failure(execute(sale, ctx({ connections: { googleAds: refreshConn({ refreshToken: "revoked-refresh-token-value" }) } })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("revoked-refresh-token-value");
    expect(fake.requests.filter((r) => r.path.includes(":upload"))).toHaveLength(0);
  });
  test("the token endpoint down: upstream_unavailable", async () => {
    fake.script({ path: "/token", status: 503 });
    expect((await failure(execute(sale, ctx({ connections: { googleAds: refreshConn({ clientId: `c${++n}` }) } })))).code).toBe("upstream_unavailable");
  });
  test("a wrong access token (401 UNAUTHENTICATED): unauthorized", async () => {
    const e = await failure(execute(sale, ctx({ connections: conn({ accessToken: "wrong-access-token-value" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-access-token-value");
  });
  test("no access to the customer (403): forbidden", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ customerId: "1111111111" }) })))).code).toBe("forbidden");
  });
  test("not allowlisted for click conversion imports (since 2026-06-15): forbidden", async () => {
    fake.script({ path: "/*/customers/*", body: fake.partial("CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE", "Customer is not allowlisted for this feature.") });
    const e = await failure(execute(sale, ctx()));
    expect(e.code).toBe("forbidden");
    expect(e.message).toContain("CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE");
  });
  test("an unknown conversion action: not_found", async () => {
    expect((await failure(execute({ ...sale, conversionAction: "customers/1234567890/conversionActions/1" }, ctx()))).code).toBe("not_found");
  });
  test("an unknown API version (HTTP 404): not_found", async () => {
    fake.script({ path: "/*/customers/*", status: 404, body: { error: { code: 404, status: "NOT_FOUND", message: "Not Found" } } });
    expect((await failure(execute(sale, ctx({ connections: conn({ apiVersion: "v1" }) })))).code).toBe("not_found");
  });
  test("a click Google cannot match (CLICK_NOT_FOUND): provider_rejected, in Google's words", async () => {
    const e = await failure(execute({ ...sale, click: { gclid: UNKNOWN_CLICK } }, ctx()));
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("CLICK_NOT_FOUND");
  });
  test("an unparseable gclid: invalid_input", async () => {
    expect((await failure(execute({ ...sale, click: { gclid: BAD_CLICK } }, ctx()))).code).toBe("invalid_input");
  });
  test("429 RESOURCE_TEMPORARILY_EXHAUSTED: rate_limited; the daily quota (RESOURCE_EXHAUSTED): quota_exceeded", async () => {
    fake.script({ path: "/*/customers/*", status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Too many requests", details: [{ errors: [{ errorCode: { quotaError: "RESOURCE_TEMPORARILY_EXHAUSTED" } }] }] } } });
    expect((await failure(execute(sale, ctx()))).code).toBe("rate_limited");
    fake.script({ path: "/*/customers/*", status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Daily quota", details: [{ errors: [{ errorCode: { quotaError: "RESOURCE_EXHAUSTED" } }] }] } } });
    expect((await failure(execute(sale, ctx()))).code).toBe("quota_exceeded");
  });
  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/*/customers/*", status: 503, body: { error: { code: 503, status: "UNAVAILABLE", message: "The service is currently unavailable." } } });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/*/customers/*", drop: true });
    expect((await failure(execute(sale, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })))).code).toBe("upstream_unavailable");
  });
  test("no answer in time: timeout", async () => {
    expect((await failure(execute(sale, ctx({ connections: conn({ customerId: SLOW_CUSTOMER, timeoutMs: 100 }) })))).code).toBe("timeout");
  });
  test("adsError builds Google's shape", () => expect(adsError(400, "INVALID_ARGUMENT", { fieldError: "REQUIRED" }, "x").status).toBe(400));
});
