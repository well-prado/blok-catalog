// The salesforce nodes against the fake Salesforce REST API: one test per behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, VERSION, startFakeSalesforce } from "../fake/server";
import upsertContract from "../nodes/v1/salesforce/upsert/upsert.contract.json";
import upsert from "../nodes/v1/salesforce/upsert/upsert";
import queryContract from "../nodes/v1/salesforce/query/query.contract.json";
import query from "../nodes/v1/salesforce/query/query";

const fake = startFakeSalesforce();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ salesforce: { instanceUrl: fake.url, accessToken: FAKE_TOKEN, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:sf", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}
function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}
const contact = { sobject: "Contact", externalIdField: "Email__c", externalId: "ana+crm@example.com", fields: { LastName: "Souza", FirstName: "Ana" } };

describe("salesforce/upsert@1", () => {
  test("201: created, PATCH by external id with the Bearer token and the fields as the body", async () => {
    const out = await upsert(contact, ctx());
    expect(out).toEqual({ status: "created", id: "003000000000001AAA" });
    fitsContract(out, upsertContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "PATCH", path: `/services/data/${VERSION}/sobjects/Contact/Email__c/ana%2Bcrm%40example.com`, body: contact.fields });
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  });

  test("the same upsert again: updated, the same record", async () => {
    await upsert(contact, ctx());
    expect(await upsert({ ...contact, fields: { LastName: "Lima" } }, ctx({ stepStarts: 2 }))).toEqual({ status: "updated", id: "003000000000001AAA" });
    expect(fake.records.Contact).toHaveLength(1);
  });

  test("204 (an older API version): updated, id null", async () => {
    fake.script({ method: "PATCH", path: "/services/data/*/sobjects/Contact/Email__c/*", status: 204 });
    expect(await upsert(contact, ctx())).toEqual({ status: "updated", id: null });
  });

  test("apiVersion and apiBase from the connection", async () => {
    await upsert(contact, ctx({ connections: conn({ instanceUrl: "https://acme.my.salesforce.com", apiBase: fake.url, apiVersion: "v59.0" }) })).catch(() => null);
    expect(fake.requests[0]!.path).toStartWith("/services/data/v59.0/sobjects/Contact/");
  });

  test("no accessToken, no instanceUrl, a bad apiVersion: configuration errors, nothing sent", async () => {
    for (const c of [{ instanceUrl: fake.url }, { accessToken: FAKE_TOKEN }, { instanceUrl: fake.url, accessToken: FAKE_TOKEN, apiVersion: "62" }]) {
      const e: any = await upsert(contact, ctx({ connections: { salesforce: c } })).catch((e) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
    }
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("a name that is not an API name: invalid_input, nothing sent", async () => {
      expect((await failure(upsert({ ...contact, sobject: "Contact/../x" }, ctx()), upsertContract)).code).toBe("invalid_input");
      expect((await failure(upsert({ ...contact, fields: { "Last Name": "x" } }, ctx()), upsertContract)).code).toBe("invalid_input");
      expect((await failure(upsert({ ...contact, externalId: "  " }, ctx()), upsertContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("an unknown field: invalid_input, in Salesforce's words", async () => {
      const e = await failure(upsert({ ...contact, fields: { Nope__c: 1 } }, ctx()), upsertContract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("INVALID_FIELD: No such column 'Nope__c'");
    });
    test("an unknown sObject: not_found", async () => {
      expect((await failure(upsert({ ...contact, sobject: "Nope__c" }, ctx()), upsertContract)).code).toBe("not_found");
    });
    test("300, more than one record with that external id: conflict", async () => {
      fake.seed("Contact", { Email__c: "dup@example.com" });
      fake.seed("Contact", { Email__c: "dup@example.com" });
      expect((await failure(upsert({ ...contact, externalId: "dup@example.com" }, ctx()), upsertContract)).code).toBe("conflict");
    });
    test("DUPLICATE_VALUE: conflict", async () => {
      fake.script({ path: "/services/data/*/sobjects/*/*/*", status: 400, body: [{ errorCode: "DUPLICATE_VALUE", message: "duplicate value found" }] });
      expect((await failure(upsert(contact, ctx()), upsertContract)).code).toBe("conflict");
    });
    test("an expired session: unauthorized, and the message does not carry the token", async () => {
      const e = await failure(upsert(contact, ctx({ connections: conn({ accessToken: "00Dexpired!token" }) })), upsertContract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).not.toContain("00Dexpired!token");
    });
    test("403 INSUFFICIENT_ACCESS: forbidden", async () => {
      fake.script({ path: "/services/data/*/sobjects/*/*/*", status: 403, body: [{ errorCode: "INSUFFICIENT_ACCESS", message: "insufficient access rights" }] });
      expect((await failure(upsert(contact, ctx()), upsertContract)).code).toBe("forbidden");
    });
    test("403 REQUEST_LIMIT_EXCEEDED (daily): quota_exceeded; (concurrent): rate_limited", async () => {
      fake.script({ path: "/services/data/*/sobjects/*/*/*", status: 403, body: [{ errorCode: "REQUEST_LIMIT_EXCEEDED", message: "TotalRequests Limit exceeded." }] });
      expect((await failure(upsert(contact, ctx()), upsertContract)).code).toBe("quota_exceeded");
      fake.script({ path: "/services/data/*/sobjects/*/*/*", status: 403, body: [{ errorCode: "REQUEST_LIMIT_EXCEEDED", message: "ConcurrentPerOrgLongTxn Limit exceeded." }] });
      expect((await failure(upsert(contact, ctx()), upsertContract)).code).toBe("rate_limited");
    });
    test("an unexpected 4xx: provider_rejected", async () => {
      fake.script({ path: "/services/data/*/sobjects/*/*/*", status: 415, body: [{ errorCode: "UNSUPPORTED_MEDIA_TYPE", message: "x" }] });
      expect((await failure(upsert(contact, ctx()), upsertContract)).code).toBe("provider_rejected");
    });
    test("429: rate_limited", async () => {
      fake.script({ path: "/services/data/*/sobjects/*/*/*", status: 429, body: [{ errorCode: "REQUEST_LIMIT_EXCEEDED_RATE", message: "slow" }] });
      expect((await failure(upsert(contact, ctx()), upsertContract)).code).toBe("rate_limited");
    });
    test("a 503, a dropped connection, nothing listening: upstream_unavailable", async () => {
      fake.script({ path: "/services/data/*/sobjects/*/*/*", status: 503, body: [{ errorCode: "SERVER_UNAVAILABLE", message: "down" }] });
      expect((await failure(upsert(contact, ctx()), upsertContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/services/data/*/sobjects/*/*/*", drop: true });
      expect((await failure(upsert(contact, ctx()), upsertContract)).code).toBe("upstream_unavailable");
      expect((await failure(upsert(contact, ctx({ connections: conn({ instanceUrl: "http://127.0.0.1:1" }) })), upsertContract)).code).toBe("upstream_unavailable");
    });
  });
});

describe("salesforce/query@1", () => {
  beforeEach(() => {
    for (const name of ["Acme", "Globex", "Initech"]) fake.seed("Account", { Name: name });
  });

  test("runs the SOQL with GET /query?q= and answers the first page with its nextRecordsUrl", async () => {
    const out = await query({ soql: "SELECT Id, Name FROM Account WHERE Industry != 'x'" }, ctx());
    fitsContract(out, queryContract);
    expect(out).toMatchObject({ totalSize: 3, done: false, nextRecordsUrl: `/services/data/${VERSION}/query/01gFAKE1-2` });
    expect(out.records).toHaveLength(2);
    expect(out.records[0]).toMatchObject({ attributes: { type: "Account" }, Name: "Acme" });
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "GET", path: `/services/data/${VERSION}/query` });
    expect(r.query.get("q")).toBe("SELECT Id, Name FROM Account WHERE Industry != 'x'");
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  });

  test("the nextRecordsUrl gives the last page", async () => {
    const first = await query({ soql: "SELECT Id FROM Account" }, ctx());
    const next = await query({ nextRecordsUrl: first.nextRecordsUrl! }, ctx());
    expect(next).toMatchObject({ done: true, nextRecordsUrl: null });
    expect(next.records).toHaveLength(1);
  });

  test("all: true uses queryAll", async () => {
    await query({ soql: "SELECT Id FROM Account", all: true }, ctx());
    expect(fake.requests[0]!.path).toBe(`/services/data/${VERSION}/queryAll`);
  });

  describe("errors", () => {
    test("no soql, or a nextRecordsUrl elsewhere: invalid_input, nothing sent", async () => {
      expect((await failure(query({}, ctx()), queryContract)).code).toBe("invalid_input");
      expect((await failure(query({ nextRecordsUrl: "https://evil.example.com/services/data/v62.0/query/x-1" }, ctx()), queryContract)).code).toBe("invalid_input");
      expect((await failure(query({ nextRecordsUrl: "/services/data/v62.0/sobjects/User" }, ctx()), queryContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("a malformed query: invalid_input, in Salesforce's words", async () => {
      const e = await failure(query({ soql: "SELEC Id FROM Account" }, ctx()), queryContract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("MALFORMED_QUERY");
    });
    test("an expired session: unauthorized", async () => {
      expect((await failure(query({ soql: "SELECT Id FROM Account" }, ctx({ connections: conn({ accessToken: "x" }) })), queryContract)).code).toBe("unauthorized");
    });
    test("403: forbidden; the daily limit: quota_exceeded", async () => {
      fake.script({ path: "/services/data/*/query", status: 403, body: [{ errorCode: "INSUFFICIENT_ACCESS", message: "no" }] });
      expect((await failure(query({ soql: "SELECT Id FROM Account" }, ctx()), queryContract)).code).toBe("forbidden");
      fake.script({ path: "/services/data/*/query", status: 403, body: [{ errorCode: "REQUEST_LIMIT_EXCEEDED", message: "TotalRequests Limit exceeded." }] });
      expect((await failure(query({ soql: "SELECT Id FROM Account" }, ctx()), queryContract)).code).toBe("quota_exceeded");
    });
    test("an unknown sObject's 404: provider_rejected (query declares no not_found)", async () => {
      fake.script({ path: "/services/data/*/query", status: 404, body: [{ errorCode: "NOT_FOUND", message: "x" }] });
      expect((await failure(query({ soql: "SELECT Id FROM Account" }, ctx()), queryContract)).code).toBe("provider_rejected");
    });
    test("429: rate_limited", async () => {
      fake.script({ path: "/services/data/*/query", status: 429 });
      expect((await failure(query({ soql: "SELECT Id FROM Account" }, ctx()), queryContract)).code).toBe("rate_limited");
    });
    test("a 5xx, nothing listening: upstream_unavailable", async () => {
      fake.script({ path: "/services/data/*/query", status: 500 });
      expect((await failure(query({ soql: "SELECT Id FROM Account" }, ctx()), queryContract)).code).toBe("upstream_unavailable");
      expect((await failure(query({ soql: "SELECT Id FROM Account" }, ctx({ connections: conn({ instanceUrl: "http://127.0.0.1:1" }) })), queryContract)).code).toBe("upstream_unavailable");
    });
  });
});

test("no answer in time: timeout (both nodes)", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new DOMException("The operation timed out.", "TimeoutError"))) as unknown as typeof fetch;
  try {
    expect((await failure(upsert(contact, ctx()), upsertContract)).code).toBe("timeout");
    expect((await failure(query({ soql: "SELECT Id FROM Account" }, ctx()), queryContract)).code).toBe("timeout");
  } finally {
    globalThis.fetch = real;
  }
});
