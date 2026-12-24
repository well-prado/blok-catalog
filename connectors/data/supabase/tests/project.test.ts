// The supabase nodes against the fake Supabase: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/project";
import update from "../nodes/v1/supabase/update/update";
import updateContract from "../nodes/v1/supabase/update/update.contract.json";
import remove from "../nodes/v1/supabase/delete/delete";
import removeContract from "../nodes/v1/supabase/delete/delete.contract.json";
import rpc from "../nodes/v1/supabase/rpc/rpc";
import rpcContract from "../nodes/v1/supabase/rpc/rpc.contract.json";
import invokeFunction from "../nodes/v1/supabase/invoke-function/invoke-function";
import invokeFunctionContract from "../nodes/v1/supabase/invoke-function/invoke-function.contract.json";
import storageDownload from "../nodes/v1/supabase/storage-download/storage-download";
import storageDownloadContract from "../nodes/v1/supabase/storage-download/storage-download.contract.json";
import storageList from "../nodes/v1/supabase/storage-list/storage-list";
import storageListContract from "../nodes/v1/supabase/storage-list/storage-list.contract.json";
import storageDelete from "../nodes/v1/supabase/storage-delete/storage-delete";
import storageDeleteContract from "../nodes/v1/supabase/storage-delete/storage-delete.contract.json";
import storageSignedUrl from "../nodes/v1/supabase/storage-signed-url/storage-signed-url";
import storageSignedUrlContract from "../nodes/v1/supabase/storage-signed-url/storage-signed-url.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { serviceKey: "fake-supabase-servicekey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { supabase: { ...conn, url: fake.url } },
  ...over,
});

describe("supabase/update@1", () => {
  const input = { table: "leads", filters: [ "id=eq.7", "stage=neq.won" ], values: { stage: "won" } };

  test("PATCH /rest/v1/leads: what it sends and what it answers", async () => {
    const out = await update(input as any, ctx());
    expect(out).toEqual({ rows: [ { id: 7, stage: "won" } ] } as any);
    fits(out, updateContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/rest/v1/leads");
    expect(Object.fromEntries(req.query)).toEqual({ id: "eq.7", stage: "neq.won" });
    expect(req.body).toEqual({ stage: "won" });
  });
});

describe("supabase/delete@1", () => {
  const input = { table: "leads", filters: [ "id=eq.7" ] };

  test("DELETE /rest/v1/leads: what it sends and what it answers", async () => {
    const out = await remove(input as any, ctx());
    expect(out).toEqual({ rows: [ { id: 7 } ] } as any);
    fits(out, removeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/rest/v1/leads");
    expect(Object.fromEntries(req.query)).toEqual({ id: "eq.7" });
  });
});

describe("supabase/rpc@1", () => {
  const input = { function: "match_docs", args: { k: 3 } };

  test("POST /rest/v1/rpc/match_docs: what it sends and what it answers", async () => {
    const out = await rpc(input as any, ctx());
    expect(out).toEqual({ status: "called", result: [ { id: 1 } ] } as any);
    fits(out, rpcContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/rest/v1/rpc/match_docs");
    expect(req.body).toEqual({ k: 3 });
  });

  test("a step that has started before sends nothing: maybe_called", async () => {
    const out = await rpc(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_called");
    fits(out, rpcContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("supabase/invoke-function@1", () => {
  const input = { function: "hello", body: { name: "Ada" } };

  test("POST /functions/v1/hello: what it sends and what it answers", async () => {
    const out = await invokeFunction(input as any, ctx());
    expect(out).toEqual({ status: "called", result: { hi: "Ada" } } as any);
    fits(out, invokeFunctionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/functions/v1/hello");
    expect(req.body).toEqual({ name: "Ada" });
  });

  test("a step that has started before sends nothing: maybe_called", async () => {
    const out = await invokeFunction(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_called");
    fits(out, invokeFunctionContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("supabase/storage-download@1", () => {
  const input = { bucket: "docs", path: "a/b c.txt" };

  test("GET /storage/v1/object/docs/a/b%20c.txt: what it sends and what it answers", async () => {
    const out = await storageDownload(input as any, ctx());
    expect(out).toEqual({ contentBase64: "aGk=", contentType: "text/plain", size: 2 } as any);
    fits(out, storageDownloadContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/storage/v1/object/docs/a/b%20c.txt");
  });

  test("a missing file comes as 400: not_found", async () => {
    fake.script({ path: "/storage/v1/object/docs/a/b%20c.txt", status: 400, body: { statusCode: "404", error: "not_found", message: "Object not found" } });
    expect((await failure(storageDownload(input, ctx()), storageDownloadContract, conn)).code).toBe("not_found");
  });
});

describe("supabase/storage-list@1", () => {
  const input = { bucket: "docs", folder: "a" };

  test("POST /storage/v1/object/list/docs: what it sends and what it answers", async () => {
    const out = await storageList(input as any, ctx());
    expect(out).toEqual({ files: [ { name: "b.txt", isFolder: false, size: 2, contentType: "text/plain", updatedAt: "2026-12-01T00:00:00Z" }, { name: "old", isFolder: true, size: null, contentType: null, updatedAt: null } ] } as any);
    fits(out, storageListContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/storage/v1/object/list/docs");
    expect(req.body).toEqual({ prefix: "a", limit: 100, offset: 0 });
  });
});

describe("supabase/storage-delete@1", () => {
  const input = { bucket: "docs", paths: [ "a/b.txt" ] };

  test("DELETE /storage/v1/object/docs: what it sends and what it answers", async () => {
    const out = await storageDelete(input as any, ctx());
    expect(out).toEqual({ deleted: [ "a/b.txt" ] } as any);
    fits(out, storageDeleteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/storage/v1/object/docs");
    expect(req.body).toEqual({ prefixes: [ "a/b.txt" ] });
  });
});

describe("supabase/storage-signed-url@1", () => {
  const input = { bucket: "docs", path: "a.txt", expiresIn: 60 };

  test("POST /storage/v1/object/sign/docs/a.txt: what it sends and what it answers", async () => {
    const out = await storageSignedUrl(input as any, ctx());
    expect(out).toEqual({ url: `${fake.url}/storage/v1/object/sign/docs/a.txt?token=t` } as any);
    fits(out, storageSignedUrlContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/storage/v1/object/sign/docs/a.txt");
    expect(req.body).toEqual({ expiresIn: 60 });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [update, { table: "leads", filters: [ "id=eq.7", "stage=neq.won" ], values: { stage: "won" } }, updateContract, "/rest/v1/leads"],
  [remove, { table: "leads", filters: [ "id=eq.7" ] }, removeContract, "/rest/v1/leads"],
  [rpc, { function: "match_docs", args: { k: 3 } }, rpcContract, "/rest/v1/rpc/match_docs"],
  [invokeFunction, { function: "hello", body: { name: "Ada" } }, invokeFunctionContract, "/functions/v1/hello"],
  [storageDownload, { bucket: "docs", path: "a/b c.txt" }, storageDownloadContract, "/storage/v1/object/docs/a/b%20c.txt"],
  [storageList, { bucket: "docs", folder: "a" }, storageListContract, "/storage/v1/object/list/docs"],
  [storageDelete, { bucket: "docs", paths: [ "a/b.txt" ] }, storageDeleteContract, "/storage/v1/object/docs"],
  [storageSignedUrl, { bucket: "docs", path: "a.txt", expiresIn: 60 }, storageSignedUrlContract, "/storage/v1/object/sign/docs/a.txt"],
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
    const e: any = await run(input, ctx({ connections: { supabase: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
