// The couchdb nodes against the fake CouchDB: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import getDocument from "../nodes/v1/couchdb/get-document/get-document";
import getDocumentContract from "../nodes/v1/couchdb/get-document/get-document.contract.json";
import saveDocument from "../nodes/v1/couchdb/save-document/save-document";
import saveDocumentContract from "../nodes/v1/couchdb/save-document/save-document.contract.json";
import findDocuments from "../nodes/v1/couchdb/find-documents/find-documents";
import findDocumentsContract from "../nodes/v1/couchdb/find-documents/find-documents.contract.json";
import deleteDocument from "../nodes/v1/couchdb/delete-document/delete-document";
import deleteDocumentContract from "../nodes/v1/couchdb/delete-document/delete-document.contract.json";
import listChanges from "../nodes/v1/couchdb/list-changes/list-changes";
import listChangesContract from "../nodes/v1/couchdb/list-changes/list-changes.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { username: "fake-couchdb-username", password: "fake-couchdb-password" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { couchdb: { ...conn, url: fake.url } },
  ...over,
});

describe("couchdb/get-document@1", () => {
  const input = { database: "loja", id: "pedido:1" };

  test("GET /loja/pedido%3A1: what it sends and what it answers", async () => {
    const out = await getDocument(input as any, ctx());
    expect(out).toEqual({ document: { total: 3 }, rev: "1-a" } as any);
    fits(out, getDocumentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/loja/pedido%3A1");
  });
});

describe("couchdb/save-document@1", () => {
  const input = { database: "loja", id: "pedido:1", document: { total: 3 }, rev: "1-a" };

  test("PUT /loja/pedido%3A1: what it sends and what it answers", async () => {
    const out = await saveDocument(input as any, ctx());
    expect(out).toEqual({ rev: "2-b" } as any);
    fits(out, saveDocumentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/loja/pedido%3A1");
    expect(Object.fromEntries(req.query)).toEqual({ rev: "1-a" });
    expect(req.body).toEqual({ total: 3 });
  });

  test("overwrite: over the rev that is there, or a new one", async () => {
    fake.script({ path: "/loja/pedido%3A1", headers: { etag: '"7-z"' }, body: "" });
    await saveDocument({ database: "loja", id: "pedido:1", document: { total: 3 }, overwrite: true }, ctx());
    expect(fake.requests.map((r) => [r.method, r.query.get("rev")])).toEqual([["HEAD", null], ["PUT", "7-z"]]);
  });

  test("a repeated step finds the document it wrote; another's is still conflict", async () => {
    fake.script({ path: "/loja/pedido%3A1", status: 409, body: refusal(409, "Document update conflict."), times: 1 });
    expect(await saveDocument({ ...input, document: { total: 3 } }, ctx({ stepStarts: 2 }))).toEqual({ rev: "1-a" });
    fake.script({ path: "/loja/pedido%3A1", status: 409, body: refusal(409, "Document update conflict."), times: 1 });
    expect((await failure(saveDocument({ ...input, document: { total: 4 } }, ctx({ stepStarts: 2 })), saveDocumentContract, conn)).code).toBe("conflict");
  });
});

describe("couchdb/find-documents@1", () => {
  const input = { database: "loja", selector: { total: { $gt: 1 } }, limit: 1 };

  test("POST /loja/_find: what it sends and what it answers", async () => {
    const out = await findDocuments(input as any, ctx());
    expect(out).toEqual({ documents: [ { _id: "a", _rev: "1-a", total: 3 } ], cursor: "g1" } as any);
    fits(out, findDocumentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/loja/_find");
    expect(req.body).toEqual({ selector: { total: { $gt: 1 } }, limit: 1 });
  });
});

describe("couchdb/delete-document@1", () => {
  const input = { database: "loja", id: "pedido:1", rev: "1-a" };

  test("DELETE /loja/pedido%3A1: what it sends and what it answers", async () => {
    const out = await deleteDocument(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteDocumentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/loja/pedido%3A1");
    expect(Object.fromEntries(req.query)).toEqual({ rev: "1-a" });
  });

  test("one that is not there", async () => {
    fake.script({ path: "/loja/pedido%3A1", status: 404, body: refusal(404, "missing") });
    expect(await deleteDocument(input, ctx())).toEqual({ deleted: false });
  });
});

describe("couchdb/list-changes@1", () => {
  const input = { database: "loja", since: "1-x", withDocuments: true };

  test("GET /loja/_changes: what it sends and what it answers", async () => {
    const out = await listChanges(input as any, ctx());
    expect(out).toEqual({ changes: [ { id: "a", rev: "1-a", deleted: false, document: { total: 3 } }, { id: "b", rev: "2-b", deleted: true, document: null } ], since: "3-z", pending: 0 } as any);
    fits(out, listChangesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/loja/_changes");
    expect(Object.fromEntries(req.query)).toEqual({ since: "1-x", limit: "100", include_docs: "true" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getDocument, { database: "loja", id: "pedido:1" }, getDocumentContract, "/loja/pedido%3A1"],
  [saveDocument, { database: "loja", id: "pedido:1", document: { total: 3 }, rev: "1-a" }, saveDocumentContract, "/loja/pedido%3A1"],
  [findDocuments, { database: "loja", selector: { total: { $gt: 1 } }, limit: 1 }, findDocumentsContract, "/loja/_find"],
  [deleteDocument, { database: "loja", id: "pedido:1", rev: "1-a" }, deleteDocumentContract, "/loja/pedido%3A1"],
  [listChanges, { database: "loja", since: "1-x", withDocuments: true }, listChangesContract, "/loja/_changes"],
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
    if (status === 404 && ["couchdb/delete-document@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { couchdb: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
