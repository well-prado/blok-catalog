// The rdstation nodes against the fake RD Station Marketing API: one test per behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_ACCESS_TOKEN, FAKE_API_KEY, startFakeRdStation } from "../fake/server";
import conversionContract from "../nodes/v1/rdstation/conversion/conversion.contract.json";
import conversion from "../nodes/v1/rdstation/conversion/conversion";
import contactContract from "../nodes/v1/rdstation/upsert-contact/upsert-contact.contract.json";
import upsertContact from "../nodes/v1/rdstation/upsert-contact/upsert-contact";

const fake = startFakeRdStation();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ rdstation: { apiKey: FAKE_API_KEY, accessToken: FAKE_ACCESS_TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:rd", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const s of [FAKE_API_KEY, FAKE_ACCESS_TOKEN, "api_key="]) expect(String(e.message)).not.toContain(s);
  return e as Error & { code: string };
}
function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("rdstation/conversion@1", () => {
  const lead = { conversionIdentifier: "newsletter", email: "Ana@Example.com", name: "Ana", tags: ["blog"], customFields: { cf_plan: "pro" } };

  test("sends one CONVERSION event, the key only in the query, and answers RD's event id", async () => {
    const legalBases = [{ category: "communications" as const, type: "consent" as const, status: "granted" as const }];
    const out = await conversion({ ...lead, phone: "+55 11 99999-0000", legalBases }, ctx());
    expect(out).toEqual({ status: "sent", eventUuid: "5408c5a3-4711-4f2e-8d0b-000000000001" });
    fitsContract(out, conversionContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/platform/conversions" });
    expect(r.query.get("api_key")).toBe(FAKE_API_KEY);
    expect(r.headers.get("authorization")).toBeNull();
    expect(r.body).toEqual({
      event_type: "CONVERSION",
      event_family: "CDP",
      payload: { cf_plan: "pro", conversion_identifier: "newsletter", email: "ana@example.com", name: "Ana", personal_phone: "+55 11 99999-0000", tags: ["blog"], legal_bases: legalBases },
    });
  });

  test("a step that started before sends nothing and answers maybe_sent", async () => {
    expect(await conversion(lead, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_sent" });
    expect(fake.requests).toHaveLength(0);
  });

  test("outside a run (stepStarts null) it sends", async () => {
    expect(await conversion(lead, ctx({ stepStarts: null }))).toMatchObject({ status: "sent" });
  });

  test("no apiKey: a configuration error, nothing sent", async () => {
    const e: any = await conversion(lead, ctx({ connections: { rdstation: { accessToken: FAKE_ACCESS_TOKEN, apiBase: fake.url } } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("not an e-mail, or a custom field without cf_: invalid_input, nothing sent", async () => {
      expect((await failure(conversion({ ...lead, email: "nope" }, ctx()), conversionContract)).code).toBe("invalid_input");
      expect((await failure(conversion({ ...lead, customFields: { plan: "x" } }, ctx()), conversionContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("RD refuses the payload: invalid_input, in RD's words", async () => {
      fake.script({ path: "/platform/conversions", status: 400, body: { errors: [{ error_type: "INVALID_FIELDS", error_message: "cf_plan is not valid" }] } });
      const e = await failure(conversion(lead, ctx()), conversionContract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("INVALID_FIELDS: cf_plan is not valid");
    });
    test("a wrong key: unauthorized, and the message does not carry it", async () => {
      const e = await failure(conversion(lead, ctx({ connections: conn({ apiKey: "wrong-key-999" }) })), conversionContract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).not.toContain("wrong-key-999");
    });
    test("403: forbidden", async () => {
      fake.script({ path: "/platform/conversions", status: 403, body: { errors: { error_type: "FORBIDDEN", error_message: "Plan has no API access" } } });
      expect((await failure(conversion(lead, ctx()), conversionContract)).code).toBe("forbidden");
    });
    test("an unexpected 4xx: provider_rejected", async () => {
      fake.script({ path: "/platform/conversions", status: 413, body: { errors: { error_type: "PAYLOAD_TOO_LARGE", error_message: "too large" } } });
      expect((await failure(conversion(lead, ctx()), conversionContract)).code).toBe("provider_rejected");
    });
    test("429: rate_limited, with Retry-After", async () => {
      fake.script({ path: "/platform/conversions", status: 429, body: { errors: { error_type: "TOO_MANY_REQUESTS", error_message: "slow down" } } });
      const e = await failure(conversion(lead, ctx()), conversionContract);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
    });
    test("a 5xx or a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: "/platform/conversions", status: 502 });
      expect((await failure(conversion(lead, ctx()), conversionContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/platform/conversions", drop: true });
      expect((await failure(conversion(lead, ctx()), conversionContract)).code).toBe("upstream_unavailable");
    });
    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(conversion(lead, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), conversionContract)).code).toBe("upstream_unavailable");
    });
  });
});

describe("rdstation/upsert-contact@1", () => {
  test("PATCHes the contact by e-mail with the Bearer token, RD's field names, and answers it", async () => {
    const out = await upsertContact({ email: "Ana@Example.com", name: "Ana", jobTitle: "CTO", tags: ["VIP"], customFields: { cf_source: "site" } }, ctx());
    expect(out).toEqual({ uuid: "c2f3d2b4-0000-4000-8000-000000000001", email: "ana@example.com", name: "Ana", tags: ["vip"] });
    fitsContract(out, contactContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "PATCH", path: "/platform/contacts/email:ana%40example.com" });
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_ACCESS_TOKEN}`);
    expect(r.body).toEqual({ cf_source: "site", name: "Ana", job_title: "CTO", tags: ["VIP"] });
  });

  test("the same upsert twice leaves one contact", async () => {
    await upsertContact({ email: "ana@example.com", name: "Ana" }, ctx());
    const again = await upsertContact({ email: "ana@example.com", name: "Ana" }, ctx({ stepStarts: 2 }));
    expect(again.uuid).toBe("c2f3d2b4-0000-4000-8000-000000000001");
    expect(fake.contacts.size).toBe(1);
  });

  test("no accessToken: a configuration error, nothing sent", async () => {
    const e: any = await upsertContact({ email: "a@b.co" }, ctx({ connections: { rdstation: { apiKey: FAKE_API_KEY, apiBase: fake.url } } })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("not an e-mail: invalid_input, nothing sent", async () => {
      expect((await failure(upsertContact({ email: "nope" }, ctx()), contactContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("an unknown custom field: invalid_input, naming the field", async () => {
      const e = await failure(upsertContact({ email: "a@b.co", customFields: { cf_nope: 1 } }, ctx()), contactContract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("cf_nope: INVALID_FIELD");
    });
    test("an expired token: unauthorized, and the message does not carry it", async () => {
      const e = await failure(upsertContact({ email: "a@b.co" }, ctx({ connections: conn({ accessToken: "expired-token-1" }) })), contactContract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).not.toContain("expired-token-1");
    });
    test("403: forbidden", async () => {
      fake.script({ path: "/platform/contacts/*", status: 403, body: { errors: { error_type: "FORBIDDEN", error_message: "no scope" } } });
      expect((await failure(upsertContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("forbidden");
    });
    test("409: conflict", async () => {
      fake.script({ path: "/platform/contacts/*", status: 409, body: { errors: { error_type: "CONFLICTING_FIELD", error_message: "The email is already in use" } } });
      expect((await failure(upsertContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("conflict");
    });
    test("an unexpected 4xx: provider_rejected", async () => {
      fake.script({ path: "/platform/contacts/*", status: 415, body: { errors: { error_type: "UNSUPPORTED_MEDIA_TYPE", error_message: "x" } } });
      expect((await failure(upsertContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("provider_rejected");
    });
    test("429: rate_limited", async () => {
      fake.script({ path: "/platform/contacts/*", status: 429, body: { errors: { error_type: "TOO_MANY_REQUESTS", error_message: "x" } } });
      expect((await failure(upsertContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("rate_limited");
    });
    test("a 5xx, a dropped connection, nothing listening: upstream_unavailable", async () => {
      fake.script({ path: "/platform/contacts/*", status: 500 });
      expect((await failure(upsertContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/platform/contacts/*", drop: true });
      expect((await failure(upsertContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("upstream_unavailable");
      expect((await failure(upsertContact({ email: "a@b.co" }, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), contactContract)).code).toBe("upstream_unavailable");
    });
  });
});

test("no answer in time: timeout (both nodes)", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new DOMException("The operation timed out.", "TimeoutError"))) as unknown as typeof fetch;
  try {
    expect((await failure(conversion({ conversionIdentifier: "x", email: "a@b.co" }, ctx()), conversionContract)).code).toBe("timeout");
    expect((await failure(upsertContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("timeout");
  } finally {
    globalThis.fetch = real;
  }
});
