// The cloudflare nodes against the fake Cloudflare: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listZones from "../nodes/v1/cloudflare/list-zones/list-zones";
import listZonesContract from "../nodes/v1/cloudflare/list-zones/list-zones.contract.json";
import listRecords from "../nodes/v1/cloudflare/list-records/list-records";
import listRecordsContract from "../nodes/v1/cloudflare/list-records/list-records.contract.json";
import createRecord from "../nodes/v1/cloudflare/create-record/create-record";
import createRecordContract from "../nodes/v1/cloudflare/create-record/create-record.contract.json";
import updateRecord from "../nodes/v1/cloudflare/update-record/update-record";
import updateRecordContract from "../nodes/v1/cloudflare/update-record/update-record.contract.json";
import deleteRecord from "../nodes/v1/cloudflare/delete-record/delete-record";
import deleteRecordContract from "../nodes/v1/cloudflare/delete-record/delete-record.contract.json";
import purgeCache from "../nodes/v1/cloudflare/purge-cache/purge-cache";
import purgeCacheContract from "../nodes/v1/cloudflare/purge-cache/purge-cache.contract.json";
import runAi from "../nodes/v1/cloudflare/run-ai/run-ai";
import runAiContract from "../nodes/v1/cloudflare/run-ai/run-ai.contract.json";
import getValue from "../nodes/v1/cloudflare/get-value/get-value";
import getValueContract from "../nodes/v1/cloudflare/get-value/get-value.contract.json";
import setValue from "../nodes/v1/cloudflare/set-value/set-value";
import setValueContract from "../nodes/v1/cloudflare/set-value/set-value.contract.json";
import queryD1 from "../nodes/v1/cloudflare/query-d1/query-d1";
import queryD1Contract from "../nodes/v1/cloudflare/query-d1/query-d1.contract.json";
import readPage from "../nodes/v1/cloudflare/read-page/read-page";
import readPageContract from "../nodes/v1/cloudflare/read-page/read-page.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiToken: "fake-cloudflare-apitoken", accountId: "acc1" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { cloudflare: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("cloudflare/list-zones@1", () => {
  const input = { name: "example.com" };

  test("GET /zones: what it sends and what it answers", async () => {
    const out = await listZones(input as any, ctx());
    expect(out).toEqual({ zones: [ { id: "z1", name: "example.com", status: "active" } ], total: 1 } as any);
    fits(out, listZonesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/zones");
    expect(Object.fromEntries(req.query)).toEqual({ name: "example.com" });
  });
});

describe("cloudflare/list-records@1", () => {
  const input = { zoneId: "z1", name: "app.example.com" };

  test("GET /zones/z1/dns_records: what it sends and what it answers", async () => {
    const out = await listRecords(input as any, ctx());
    expect(out).toEqual({ records: [ { id: "r1", type: "A", name: "app.example.com", content: "192.0.2.1", ttl: 1, proxied: true, comment: null } ], total: 1 } as any);
    fits(out, listRecordsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/zones/z1/dns_records");
    expect(Object.fromEntries(req.query)).toEqual({ "name.exact": "app.example.com" });
  });
});

describe("cloudflare/create-record@1", () => {
  const input = { zoneId: "z1", type: "A", name: "app.example.com", content: "192.0.2.1", proxied: true };

  test("POST /zones/z1/dns_records: what it sends and what it answers", async () => {
    const out = await createRecord(input as any, ctx());
    expect(out).toEqual({ record: { id: "r1", type: "A", name: "app.example.com", content: "192.0.2.1", ttl: 1, proxied: true, comment: null } } as any);
    fits(out, createRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/zones/z1/dns_records");
    expect(req.body).toEqual({ type: "A", name: "app.example.com", content: "192.0.2.1", ttl: 1, proxied: true });
  });

  test("one that is there: conflict, and a token it does not know: unauthorized, though the statuses say 400 and 403", async () => {
    for (const [status, code, want] of [[400, 81058, "conflict"], [403, 9109, "unauthorized"], [400, 6003, "unauthorized"], [400, 9005, "invalid_input"]] as const) {
      fake.script({ path: "/zones/z1/dns_records", status, body: { success: false, errors: [{ code, message: "the reason" }] } });
      expect((await failure(createRecord(input as any, ctx()), createRecordContract, conn)).code).toBe(want);
    }
  });
});

describe("cloudflare/update-record@1", () => {
  const input = { zoneId: "z1", recordId: "r1", content: "192.0.2.1" };

  test("PATCH /zones/z1/dns_records/r1: what it sends and what it answers", async () => {
    const out = await updateRecord(input as any, ctx());
    expect(out).toEqual({ record: { id: "r1", type: "A", name: "app.example.com", content: "192.0.2.1", ttl: 1, proxied: true, comment: null } } as any);
    fits(out, updateRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/zones/z1/dns_records/r1");
    expect(req.body).toEqual({ content: "192.0.2.1" });
  });
});

describe("cloudflare/delete-record@1", () => {
  const input = { zoneId: "z1", recordId: "r1" };

  test("DELETE /zones/z1/dns_records/r1: what it sends and what it answers", async () => {
    const out = await deleteRecord(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteRecordContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/zones/z1/dns_records/r1");
  });
});

describe("cloudflare/purge-cache@1", () => {
  const input = { zoneId: "z1", urls: [ "https://example.com/a.css" ] };

  test("POST /zones/z1/purge_cache: what it sends and what it answers", async () => {
    const out = await purgeCache(input as any, ctx());
    expect(out).toEqual({ purged: true } as any);
    fits(out, purgeCacheContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/zones/z1/purge_cache");
    expect(req.body).toEqual({ files: [ "https://example.com/a.css" ] });
  });
});

describe("cloudflare/run-ai@1", () => {
  const input = { model: "@cf/meta/llama-3.1-8b-instruct", input: { prompt: "Oi" } };

  test("POST /accounts/acc1/ai/run/@cf/meta/llama-3.1-8b-instruct: what it sends and what it answers", async () => {
    const out = await runAi(input as any, ctx({ connections: { cloudflare: { ...conn, ...{ accountId: "acc1" }, apiBase: fake.url } } }));
    expect(out).toEqual({ result: { response: "Olá!" }, contentBase64: null } as any);
    fits(out, runAiContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/accounts/acc1/ai/run/@cf/meta/llama-3.1-8b-instruct");
    expect(req.body).toEqual({ prompt: "Oi" });
  });

  test("a model that answers a picture", async () => {
    fake.script({ path: "/accounts/acc1/ai/run/@cf/meta/llama-3.1-8b-instruct", headers: { "content-type": "text/plain" }, body: "png!" });
    expect(await runAi(input, ctx())).toEqual({ result: null, contentBase64: "cG5nIQ==" });
  });
});

describe("cloudflare/get-value@1", () => {
  const input = { namespaceId: "ns1", key: "a/b" };

  test("GET /accounts/acc1/storage/kv/namespaces/ns1/values/a%2Fb: what it sends and what it answers", async () => {
    const out = await getValue(input as any, ctx({ connections: { cloudflare: { ...conn, ...{ accountId: "acc1" }, apiBase: fake.url } } }));
    expect(out).toEqual({ value: "oi" } as any);
    fits(out, getValueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/accounts/acc1/storage/kv/namespaces/ns1/values/a%2Fb");
  });

  test("no such key: null; no such namespace: not_found", async () => {
    const path = "/accounts/acc1/storage/kv/namespaces/ns1/values/a%2Fb";
    const no = (code: number, message: string) => ({ path, status: 404, body: { success: false, errors: [{ code, message }] } });
    fake.script(no(10009, "get: 'key not found'"), no(10013, "get: 'namespace not found'"));
    expect(await getValue(input, ctx())).toEqual({ value: null });
    expect((await failure(getValue(input, ctx()), getValueContract, conn)).code).toBe("not_found");
  });
});

describe("cloudflare/set-value@1", () => {
  const input = { namespaceId: "ns1", key: "k", value: "oi", expiresInSeconds: 60 };

  test("PUT /accounts/acc1/storage/kv/namespaces/ns1/values/k: what it sends and what it answers", async () => {
    const out = await setValue(input as any, ctx({ connections: { cloudflare: { ...conn, ...{ accountId: "acc1" }, apiBase: fake.url } } }));
    expect(out).toEqual({ written: true } as any);
    fits(out, setValueContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/accounts/acc1/storage/kv/namespaces/ns1/values/k");
    expect(Object.fromEntries(req.query)).toEqual({ expiration_ttl: "60" });
  });
});

describe("cloudflare/query-d1@1", () => {
  const input = { databaseId: "d1", sql: "SELECT * FROM t WHERE id = ?", params: [ "1" ] };

  test("POST /accounts/acc1/d1/database/d1/query: what it sends and what it answers", async () => {
    const out = await queryD1(input as any, ctx({ connections: { cloudflare: { ...conn, ...{ accountId: "acc1" }, apiBase: fake.url } } }));
    expect(out).toEqual({ rows: [ { id: 1 } ], changes: 0, lastRowId: 0 } as any);
    fits(out, queryD1Contract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/accounts/acc1/d1/database/d1/query");
    expect(req.body).toEqual({ sql: "SELECT * FROM t WHERE id = ?", params: [ "1" ] });
  });
});

describe("cloudflare/read-page@1", () => {
  const input = { url: "https://example.com" };

  test("POST /accounts/acc1/browser-rendering/markdown: what it sends and what it answers", async () => {
    const out = await readPage(input as any, ctx({ connections: { cloudflare: { ...conn, ...{ accountId: "acc1" }, apiBase: fake.url } } }));
    expect(out).toEqual({ markdown: "# Example", title: "Example", finalUrl: "https://example.com/", pageStatus: 200 } as any);
    fits(out, readPageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/accounts/acc1/browser-rendering/markdown");
    expect(req.body).toEqual({ url: "https://example.com" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listZones, { name: "example.com" }, listZonesContract, "/zones"],
  [listRecords, { zoneId: "z1", name: "app.example.com" }, listRecordsContract, "/zones/z1/dns_records"],
  [createRecord, { zoneId: "z1", type: "A", name: "app.example.com", content: "192.0.2.1", proxied: true }, createRecordContract, "/zones/z1/dns_records"],
  [updateRecord, { zoneId: "z1", recordId: "r1", content: "192.0.2.1" }, updateRecordContract, "/zones/z1/dns_records/r1"],
  [deleteRecord, { zoneId: "z1", recordId: "r1" }, deleteRecordContract, "/zones/z1/dns_records/r1"],
  [purgeCache, { zoneId: "z1", urls: [ "https://example.com/a.css" ] }, purgeCacheContract, "/zones/z1/purge_cache"],
  [runAi, { model: "@cf/meta/llama-3.1-8b-instruct", input: { prompt: "Oi" } }, runAiContract, "/accounts/acc1/ai/run/@cf/meta/llama-3.1-8b-instruct"],
  [getValue, { namespaceId: "ns1", key: "a/b" }, getValueContract, "/accounts/acc1/storage/kv/namespaces/ns1/values/a%2Fb"],
  [setValue, { namespaceId: "ns1", key: "k", value: "oi", expiresInSeconds: 60 }, setValueContract, "/accounts/acc1/storage/kv/namespaces/ns1/values/k"],
  [queryD1, { databaseId: "d1", sql: "SELECT * FROM t WHERE id = ?", params: [ "1" ] }, queryD1Contract, "/accounts/acc1/d1/database/d1/query"],
  [readPage, { url: "https://example.com" }, readPageContract, "/accounts/acc1/browser-rendering/markdown"],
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
    if (status === 404 && ["cloudflare/get-value@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { cloudflare: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
