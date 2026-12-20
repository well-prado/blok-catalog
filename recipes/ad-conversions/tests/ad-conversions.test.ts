// The recipe ejected into a real app with the four marketing connectors, run under blokctl dev --workers against
// their fakes: each sale goes to every platform turned on, hashed, with the pixel's event id, once.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash, createHmac } from "node:crypto";
import { FAKE_MEASUREMENT, FAKE_SECRET, startFakeGa4 } from "../../../connectors/marketing/ga4/fake/server";
import { FAKE as GOOGLE, startFakeGoogleAds } from "../../../connectors/marketing/google-ads/fake/server";
import { FAKE_PIXEL as META_PIXEL, FAKE_TOKEN as META_TOKEN, startFakeMeta } from "../../../connectors/marketing/meta-capi/fake/server";
import { FAKE_PIXEL as TIKTOK_PIXEL, FAKE_TOKEN as TIKTOK_TOKEN, startFakeTiktok } from "../../../connectors/marketing/tiktok/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const SECRET = `whsec_${Buffer.from("ad-conversions-events-secret-01").toString("base64")}`;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function signed(body: string, secret = SECRET) {
  const id = `msg_${crypto.randomUUID()}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", Buffer.from(secret.slice("whsec_".length), "base64")).update(`${id}.${ts}.${body}`).digest("base64");
  return { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` };
}

describe.skipIf(!hasBlokctl)("ad-conversions", () => {
  const meta = startFakeMeta();
  const google = startFakeGoogleAds();
  const ga4 = startFakeGa4();
  const tiktok = startFakeTiktok();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("ad-conversions", {
      connections: {
        metaCapi: { provider: "meta-capi", fields: { pixelId: META_PIXEL, accessToken: META_TOKEN, apiBase: meta.url } },
        googleAds: { provider: "google-ads", fields: { developerToken: GOOGLE.developerToken, customerId: GOOGLE.customerId, conversionAction: GOOGLE.conversionAction, accessToken: GOOGLE.accessToken, apiBase: google.url } },
        ga4: { provider: "ga4", fields: { measurementId: FAKE_MEASUREMENT, apiSecret: FAKE_SECRET, apiBase: ga4.url } },
        tiktok: { provider: "tiktok", fields: { pixelCode: TIKTOK_PIXEL, accessToken: TIKTOK_TOKEN, apiBase: tiktok.url } },
      },
      env: { AD_EVENTS_SECRET: SECRET, BLOK_PUBLIC_ADS_META: "on", BLOK_PUBLIC_ADS_GOOGLE: "on", BLOK_PUBLIC_ADS_GA4: "on", BLOK_PUBLIC_ADS_TIKTOK: "on" },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    for (const f of [meta, google, ga4, tiktok]) f.stop();
  });

  const sale = (eventId: string, over: Record<string, unknown> = {}, secret = SECRET) => {
    const body = JSON.stringify({
      eventId,
      valueCents: 4990,
      eventTime: 1_766_400_000,
      email: "  Ana.Souza@Example.COM ",
      phone: "(11) 98765-4321",
      ip: "203.0.113.7",
      userAgent: "Mozilla/5.0",
      click: { fbp: "fb.1.1700000000000.123", fbclid: "IwAR-fake", gclid: "gclid-fake-1", ttclid: "tt-fake" },
      ...over,
    });
    return fetch(`${app.url}/ad-conversions/sales`, { method: "POST", headers: signed(body, secret), body });
  };
  const status = async (eventId: string) => {
    const res = await fetch(`${app.url}/ad-conversions/sales/${eventId}`, { headers: { authorization: "Bearer dev:backoffice" } });
    return { status: res.status, body: await res.json() };
  };
  const settled = (eventId: string, n: number) =>
    eventually(async () => {
      const { body } = await status(eventId);
      return body.deliveries?.length === n && body.deliveries.every((d: any) => d.status !== "queued") && body;
    }, 20_000);
  const metaEvents = (id: string) => meta.requests.flatMap((r: any) => r.body?.data ?? []).filter((e: any) => e.event_id === id);
  const tiktokEvents = (id: string) => tiktok.requests.flatMap((r: any) => r.body?.data ?? []).filter((e: any) => e.event_id === id);
  const ga4Events = (id: string) => ga4.requestsTo("/mp/collect", "POST").flatMap((r: any) => r.body?.events ?? []).filter((e: any) => e.params?.transaction_id === id);
  const googleUploads = (id: string) => google.requests.filter((r: any) => r.path.endsWith(":uploadClickConversions")).flatMap((r: any) => r.body?.conversions ?? []).filter((c: any) => c.orderId === id);

  const EMAIL = sha256("ana.souza@example.com");
  const PHONE_E164 = sha256("+5511987654321");
  const PHONE_DIGITS = sha256("5511987654321");

  test("a sale goes to Meta, Google Ads, GA4 and TikTok with the event id and hashed e-mail and phone", async () => {
    const res = await sale("order-1");
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ received: true, eventId: "order-1", recorded: 1 });
    const done = await settled("order-1", 4);
    expect(done.deliveries.map((d: any) => [d.provider, d.status])).toEqual([["ga4", "sent"], ["google-ads", "sent"], ["meta", "sent"], ["tiktok", "sent"]]);
    expect(done.sale).toMatchObject({ emailHash: EMAIL, phoneHash: PHONE_E164, phoneDigitsHash: PHONE_DIGITS });
    expect(JSON.stringify(done.sale)).not.toContain("Souza"); // the clear e-mail is never kept

    const [m] = metaEvents("order-1");
    expect(m).toMatchObject({ event_name: "Purchase", event_time: 1_766_400_000, user_data: { em: [EMAIL], ph: [PHONE_DIGITS], client_ip_address: "203.0.113.7", fbp: "fb.1.1700000000000.123" }, custom_data: { value: 49.9, currency: "BRL" } });
    const [t] = tiktokEvents("order-1");
    expect(t).toMatchObject({ event: "CompletePayment", user: { email: EMAIL, phone: PHONE_E164, ttclid: "tt-fake" } });
    const [g] = ga4Events("order-1");
    expect(g).toMatchObject({ name: "purchase", params: { value: 49.9, currency: "BRL" } });
    const [ads] = googleUploads("order-1");
    expect(ads).toMatchObject({ gclid: "gclid-fake-1", conversionValue: 49.9, currencyCode: "BRL" });
    expect(JSON.stringify(ads.userIdentifiers)).toContain(EMAIL);
    for (const f of [meta, tiktok, ga4, google]) expect(JSON.stringify(f.requests)).not.toContain("Souza");
  }, 30_000);

  test("the same sale posted again sends nothing more", async () => {
    await sale("order-dup");
    await settled("order-dup", 4);
    const again = await sale("order-dup");
    expect(await again.json()).toMatchObject({ recorded: 0 });
    await Bun.sleep(2000);
    expect(metaEvents("order-dup")).toHaveLength(1);
    expect(tiktokEvents("order-dup")).toHaveLength(1);
    expect(ga4Events("order-dup")).toHaveLength(1);
    expect(googleUploads("order-dup")).toHaveLength(1);
  }, 30_000);

  test("without a Google click id, Google Ads is skipped; without e-mail or phone, no hash is sent for them", async () => {
    await sale("order-noclick", { email: null, phone: undefined, click: { fbp: "fb.1.1.2" } });

    const done = await settled("order-noclick", 3);
    expect(done.deliveries.map((d: any) => d.provider)).toEqual(["ga4", "meta", "tiktok"]);
    expect(done.sale).toMatchObject({ emailHash: null, phoneHash: null, phoneDigitsHash: null });
    expect(metaEvents("order-noclick")[0].user_data.em).toBeUndefined();
  }, 30_000);

  test("a sale with a wrong signature is a 401 and is not recorded", async () => {
    expect((await sale("order-forged", {}, `whsec_${Buffer.from("not-the-secret").toString("base64")}`)).status).toBe(401);
    expect((await status("order-forged")).status).toBe(404);
  });

  test("one platform failing for good does not stop the others, and is kept as failed", async () => {
    tiktok.script({ method: "POST", path: "/open_api/v1.3/event/track/", status: 200, body: { code: 40002, message: "Invalid parameter", request_id: "x", data: {} } });
    await sale("order-partial");
    const done = await settled("order-partial", 4);
    const by = Object.fromEntries(done.deliveries.map((d: any) => [d.provider, d]));
    expect(by.tiktok).toMatchObject({ status: "failed", detail: expect.stringContaining("invalid_input") });
    for (const p of ["meta", "ga4", "google-ads"]) expect(by[p].status).toBe("sent");
  }, 30_000);

  test("while Meta is down its send is retried until it goes through, once", async () => {
    meta.script({ method: "POST", path: `/v26.0/${META_PIXEL}/events`, status: 503, times: 2 });
    await sale("order-outage");
    const done = await settled("order-outage", 4);
    expect(done.deliveries.every((d: any) => d.status === "sent")).toBe(true);
    expect(metaEvents("order-outage").length).toBeGreaterThanOrEqual(3); // each try carries the same event_id: Meta keeps one
  }, 40_000);
});
