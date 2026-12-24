// The notion nodes against the fake Notion: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/workspace";
import getPage from "../nodes/v1/notion/get-page/get-page";
import getPageContract from "../nodes/v1/notion/get-page/get-page.contract.json";
import getBlocks from "../nodes/v1/notion/get-blocks/get-blocks";
import getBlocksContract from "../nodes/v1/notion/get-blocks/get-blocks.contract.json";
import appendBlocks from "../nodes/v1/notion/append-blocks/append-blocks";
import appendBlocksContract from "../nodes/v1/notion/append-blocks/append-blocks.contract.json";
import createChildPage from "../nodes/v1/notion/create-child-page/create-child-page";
import createChildPageContract from "../nodes/v1/notion/create-child-page/create-child-page.contract.json";
import search from "../nodes/v1/notion/search/search";
import searchContract from "../nodes/v1/notion/search/search.contract.json";
import getDatabase from "../nodes/v1/notion/get-database/get-database";
import getDatabaseContract from "../nodes/v1/notion/get-database/get-database.contract.json";
import createDatabase from "../nodes/v1/notion/create-database/create-database";
import createDatabaseContract from "../nodes/v1/notion/create-database/create-database.contract.json";
import addComment from "../nodes/v1/notion/add-comment/add-comment";
import addCommentContract from "../nodes/v1/notion/add-comment/add-comment.contract.json";
import listUsers from "../nodes/v1/notion/list-users/list-users";
import listUsersContract from "../nodes/v1/notion/list-users/list-users.contract.json";
import verifyWebhook from "../nodes/v1/notion/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/notion/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./failures";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-notion-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { notion: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("notion/get-page@1", () => {
  const input = { pageId: "p1" };

  test("GET /v1/pages/p1: what it sends and what it answers", async () => {
    const out = await getPage(input as any, ctx());
    expect(out).toEqual({ page: { id: "p1", title: "The plan", url: "https://notion.so/p1", parent: { type: "workspace", workspace: true }, properties: { Name: { type: "title", title: [ { plain_text: "The " }, { plain_text: "plan" } ] } }, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", archived: false } } as any);
    fits(out, getPageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/pages/p1");
  });
});

describe("notion/get-blocks@1", () => {
  const input = { blockId: "p1", pageSize: 50 };

  test("GET /v1/blocks/p1/children: what it sends and what it answers", async () => {
    const out = await getBlocks(input as any, ctx());
    expect(out).toEqual({ text: "Hi", blocks: [ { id: "b1", type: "paragraph", text: "Hi", hasChildren: false, block: { id: "b1", type: "paragraph", has_children: false, paragraph: { rich_text: [ { plain_text: "Hi" } ] } } }, { id: "b2", type: "divider", text: "", hasChildren: false, block: { id: "b2", type: "divider", has_children: false, divider: {} } } ], nextCursor: null } as any);
    fits(out, getBlocksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/blocks/p1/children");
    expect(Object.fromEntries(req.query)).toEqual({ page_size: "50" });
  });
});

describe("notion/append-blocks@1", () => {
  const input = { blockId: "p1", text: "One\n\nTwo" };

  test("PATCH /v1/blocks/p1/children: what it sends and what it answers", async () => {
    const out = await appendBlocks(input as any, ctx());
    expect(out).toEqual({ status: "appended", blockIds: [ "b1", "b2" ] } as any);
    fits(out, appendBlocksContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/v1/blocks/p1/children");
    expect(req.body).toEqual({ children: [ { object: "block", type: "paragraph", paragraph: { rich_text: [ { type: "text", text: { content: "One" } } ] } }, { object: "block", type: "paragraph", paragraph: { rich_text: [ { type: "text", text: { content: "Two" } } ] } } ] });
  });

  test("a step that has started before sends nothing: maybe_appended", async () => {
    const out = await appendBlocks(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_appended");
    fits(out, appendBlocksContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a long line is cut in pieces of 2000 characters", async () => {
    await appendBlocks({ blockId: "p1", text: "x".repeat(4500) }, ctx());
    expect(fake.requests[0]!.body.children[0].paragraph.rich_text.map((x: any) => x.text.content.length)).toEqual([2000, 2000, 500]);
  });
});

describe("notion/create-child-page@1", () => {
  const input = { parentPageId: "p0", title: "Notes", emoji: "📝" };

  test("POST /v1/pages: what it sends and what it answers", async () => {
    const out = await createChildPage(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "p1", url: "https://notion.so/p1" } as any);
    fits(out, createChildPageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/pages");
    expect(req.body).toEqual({ parent: { page_id: "p0" }, properties: { title: { title: [ { type: "text", text: { content: "Notes" } } ] } }, icon: { type: "emoji", emoji: "📝" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createChildPage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createChildPageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("notion/search@1", () => {
  const input = { query: "plan", type: "page", newestFirst: true };

  test("POST /v1/search: what it sends and what it answers", async () => {
    const out = await search(input as any, ctx());
    expect(out).toEqual({ results: [ { id: "p1", type: "page", title: "The plan", url: "https://notion.so/p1", updatedAt: "2026-12-02T00:00:00Z" }, { id: "d1", type: "database", title: "Tasks", url: "https://notion.so/d1", updatedAt: "2026-12-02T00:00:00Z" } ], nextCursor: "c2" } as any);
    fits(out, searchContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/search");
    expect(req.body).toEqual({ query: "plan", filter: { property: "object", value: "page" }, sort: { timestamp: "last_edited_time", direction: "descending" } });
  });
});

describe("notion/get-database@1", () => {
  const input = { databaseId: "d1" };

  test("GET /v1/databases/d1: what it sends and what it answers", async () => {
    const out = await getDatabase(input as any, ctx());
    expect(out).toEqual({ id: "d1", title: "Tasks", url: "https://notion.so/d1", columns: [ { name: "Name", type: "title", options: [] }, { name: "Stage", type: "select", options: [ "New", "Won" ] } ] } as any);
    fits(out, getDatabaseContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/databases/d1");
  });
});

describe("notion/create-database@1", () => {
  const input = { parentPageId: "p0", title: "Tasks", properties: { Name: { title: {} } } };

  test("POST /v1/databases: what it sends and what it answers", async () => {
    const out = await createDatabase(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "d2", url: "https://notion.so/d2" } as any);
    fits(out, createDatabaseContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/databases");
    expect(req.body).toEqual({ parent: { type: "page_id", page_id: "p0" }, title: [ { type: "text", text: { content: "Tasks" } } ], properties: { Name: { title: {} } } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createDatabase(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createDatabaseContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("notion/add-comment@1", () => {
  const input = { pageId: "p1", text: "Done" };

  test("POST /v1/comments: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "created", commentId: "c1" } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/comments");
    expect(req.body).toEqual({ parent: { page_id: "p1" }, rich_text: [ { type: "text", text: { content: "Done" } } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("notion/list-users@1", () => {
  const input = { pageSize: 10 };

  test("GET /v1/users: what it sends and what it answers", async () => {
    const out = await listUsers(input as any, ctx());
    expect(out).toEqual({ users: [ { id: "u1", name: "Ada", type: "person", email: "ada@example.com" } ], nextCursor: null } as any);
    fits(out, listUsersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/users");
    expect(Object.fromEntries(req.query)).toEqual({ page_size: "10" });
  });
});

describe("notion/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { notion: { webhookToken: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha256=33498726491e768208bda3f2bc2b0422247d3cdc999132e227fe60f97133dce2","body":"{\"id\":\"ev1\",\"type\":\"page.content_updated\",\"entity\":{\"id\":\"p1\",\"type\":\"page\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"page.content_updated","entityId":"p1","event":{"id":"ev1","type":"page.content_updated","entity":{"id":"p1","type":"page"}}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookToken");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getPage, { pageId: "p1" }, getPageContract, "/v1/pages/p1"],
  [getBlocks, { blockId: "p1", pageSize: 50 }, getBlocksContract, "/v1/blocks/p1/children"],
  [appendBlocks, { blockId: "p1", text: "One\n\nTwo" }, appendBlocksContract, "/v1/blocks/p1/children"],
  [createChildPage, { parentPageId: "p0", title: "Notes", emoji: "📝" }, createChildPageContract, "/v1/pages"],
  [search, { query: "plan", type: "page", newestFirst: true }, searchContract, "/v1/search"],
  [getDatabase, { databaseId: "d1" }, getDatabaseContract, "/v1/databases/d1"],
  [createDatabase, { parentPageId: "p0", title: "Tasks", properties: { Name: { title: {} } } }, createDatabaseContract, "/v1/databases"],
  [addComment, { pageId: "p1", text: "Done" }, addCommentContract, "/v1/comments"],
  [listUsers, { pageSize: 10 }, listUsersContract, "/v1/users"],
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
    const e: any = await run(input, ctx({ connections: { notion: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
