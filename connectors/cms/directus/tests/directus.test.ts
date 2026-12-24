// The directus nodes against the fake Directus: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listItems from "../nodes/v1/directus/list-items/list-items";
import listItemsContract from "../nodes/v1/directus/list-items/list-items.contract.json";
import getItem from "../nodes/v1/directus/get-item/get-item";
import getItemContract from "../nodes/v1/directus/get-item/get-item.contract.json";
import createItem from "../nodes/v1/directus/create-item/create-item";
import createItemContract from "../nodes/v1/directus/create-item/create-item.contract.json";
import updateItem from "../nodes/v1/directus/update-item/update-item";
import updateItemContract from "../nodes/v1/directus/update-item/update-item.contract.json";
import deleteItem from "../nodes/v1/directus/delete-item/delete-item";
import deleteItemContract from "../nodes/v1/directus/delete-item/delete-item.contract.json";
import uploadFile from "../nodes/v1/directus/upload-file/upload-file";
import uploadFileContract from "../nodes/v1/directus/upload-file/upload-file.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-directus-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { directus: { ...conn, url: fake.url } },
  ...over,
});

describe("directus/list-items@1", () => {
  const input = { collection: "articles", filter: { views: { _gt: 1 } }, sort: [ "-views" ], fields: [ "id", "title" ], limit: 1, page: 2 };

  test("GET /items/articles: what it sends and what it answers", async () => {
    const out = await listItems(input as any, ctx());
    expect(out).toEqual({ items: [ { id: 1, title: "Olá" } ], total: 4 } as any);
    fits(out, listItemsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/items/articles");
    expect(Object.fromEntries(req.query)).toEqual({ filter: "{\"views\":{\"_gt\":1}}", sort: "-views", fields: "id,title", limit: "1", page: "2", meta: "filter_count" });
  });
});

describe("directus/get-item@1", () => {
  const input = { collection: "articles", id: "1" };

  test("GET /items/articles/1: what it sends and what it answers", async () => {
    const out = await getItem(input as any, ctx());
    expect(out).toEqual({ item: { id: 1, title: "Olá", views: 3 } } as any);
    fits(out, getItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/items/articles/1");
  });
});

describe("directus/create-item@1", () => {
  const input = { collection: "articles", data: { title: "Olá", views: 3 } };

  test("POST /items/articles: what it sends and what it answers", async () => {
    const out = await createItem(input as any, ctx());
    expect(out).toEqual({ status: "created", item: { id: 1, title: "Olá", views: 3 } } as any);
    fits(out, createItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/items/articles");
    expect(req.body).toEqual({ title: "Olá", views: 3 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createItem(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createItemContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a value another item has: conflict", async () => {
    fake.script({ path: "/items/articles", status: 400, body: { errors: [{ message: 'Value "Olá" has to be unique.', extensions: { code: "RECORD_NOT_UNIQUE" } }] } });
    expect((await failure(createItem(input, ctx()), createItemContract, conn)).code).toBe("conflict");
  });
});

describe("directus/update-item@1", () => {
  const input = { collection: "articles", id: "1", data: { views: 3 } };

  test("PATCH /items/articles/1: what it sends and what it answers", async () => {
    const out = await updateItem(input as any, ctx());
    expect(out).toEqual({ item: { id: 1, title: "Olá", views: 3 } } as any);
    fits(out, updateItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/items/articles/1");
    expect(req.body).toEqual({ views: 3 });
  });

  test("an item that does not exist: Directus answers 204, the node says forbidden as reading it does", async () => {
    fake.script({ path: "/items/articles/1", status: 204, body: "" }, { path: "/items/articles/1", status: 403, body: refusal(403, "You don't have permission to access this.") });
    expect((await failure(updateItem(input, ctx()), updateItemContract, conn)).code).toBe("forbidden");
  });
});

describe("directus/delete-item@1", () => {
  const input = { collection: "articles", id: "1" };

  test("DELETE /items/articles/1: what it sends and what it answers", async () => {
    const out = await deleteItem(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/items/articles/1");
  });
});

describe("directus/upload-file@1", () => {
  const input = { filename: "a.txt", contentBase64: "b2k=", contentType: "text/plain", title: "A" };

  test("POST /files: what it sends and what it answers", async () => {
    const out = await uploadFile(input as any, ctx());
    expect(out).toEqual({ status: "created", fileId: "f1", size: 2 } as any);
    fits(out, uploadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/files");
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await uploadFile(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, uploadFileContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listItems, { collection: "articles", filter: { views: { _gt: 1 } }, sort: [ "-views" ], fields: [ "id", "title" ], limit: 1, page: 2 }, listItemsContract, "/items/articles"],
  [getItem, { collection: "articles", id: "1" }, getItemContract, "/items/articles/1"],
  [createItem, { collection: "articles", data: { title: "Olá", views: 3 } }, createItemContract, "/items/articles"],
  [updateItem, { collection: "articles", id: "1", data: { views: 3 } }, updateItemContract, "/items/articles/1"],
  [deleteItem, { collection: "articles", id: "1" }, deleteItemContract, "/items/articles/1"],
  [uploadFile, { filename: "a.txt", contentBase64: "b2k=", contentType: "text/plain", title: "A" }, uploadFileContract, "/files"],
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
    const e: any = await run(input, ctx({ connections: { directus: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
