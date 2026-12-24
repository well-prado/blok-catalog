// The strapi nodes against the fake Strapi: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listDocuments from "../nodes/v1/strapi/list-documents/list-documents";
import listDocumentsContract from "../nodes/v1/strapi/list-documents/list-documents.contract.json";
import createDocument from "../nodes/v1/strapi/create-document/create-document";
import createDocumentContract from "../nodes/v1/strapi/create-document/create-document.contract.json";
import updateDocument from "../nodes/v1/strapi/update-document/update-document";
import updateDocumentContract from "../nodes/v1/strapi/update-document/update-document.contract.json";
import deleteDocument from "../nodes/v1/strapi/delete-document/delete-document";
import deleteDocumentContract from "../nodes/v1/strapi/delete-document/delete-document.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiToken: "fake-strapi-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { strapi: { ...conn, url: fake.url } },
  ...over,
});

describe("strapi/list-documents@1", () => {
  const input = { type: "articles", filters: { title: { $contains: "blok" } } };

  test("GET /api/articles: what it sends and what it answers", async () => {
    const out = await listDocuments(input as any, ctx());
    expect(out).toEqual({ documents: [ { id: 1, documentId: "d1", title: "blok" } ], total: 1 } as any);
    fits(out, listDocumentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/articles");
    expect(Object.fromEntries(req.query)).toEqual({ "filters[title][$contains]": "blok", "pagination[page]": "1", "pagination[pageSize]": "25" });
  });
});

describe("strapi/create-document@1", () => {
  const input = { type: "articles", data: { title: "blok" }, draft: true };

  test("POST /api/articles: what it sends and what it answers", async () => {
    const out = await createDocument(input as any, ctx());
    expect(out).toEqual({ status: "created", document: { id: 1, documentId: "d1", title: "blok" } } as any);
    fits(out, createDocumentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/articles");
    expect(Object.fromEntries(req.query)).toEqual({ status: "draft" });
    expect(req.body).toEqual({ data: { title: "blok" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createDocument(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createDocumentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("strapi/update-document@1", () => {
  const input = { type: "articles", documentId: "d1", data: { title: "new" } };

  test("PUT /api/articles/d1: what it sends and what it answers", async () => {
    const out = await updateDocument(input as any, ctx());
    expect(out).toEqual({ document: { id: 1, documentId: "d1", title: "new" } } as any);
    fits(out, updateDocumentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/articles/d1");
    expect(req.body).toEqual({ data: { title: "new" } });
  });
});

describe("strapi/delete-document@1", () => {
  const input = { type: "articles", documentId: "d1" };

  test("DELETE /api/articles/d1: what it sends and what it answers", async () => {
    const out = await deleteDocument(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteDocumentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/api/articles/d1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listDocuments, { type: "articles", filters: { title: { $contains: "blok" } } }, listDocumentsContract, "/api/articles"],
  [createDocument, { type: "articles", data: { title: "blok" }, draft: true }, createDocumentContract, "/api/articles"],
  [updateDocument, { type: "articles", documentId: "d1", data: { title: "new" } }, updateDocumentContract, "/api/articles/d1"],
  [deleteDocument, { type: "articles", documentId: "d1" }, deleteDocumentContract, "/api/articles/d1"],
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
    const e: any = await run(input, ctx({ connections: { strapi: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
