// The trello nodes against the fake Trello: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/board";
import getCard from "../nodes/v1/trello/get-card/get-card";
import getCardContract from "../nodes/v1/trello/get-card/get-card.contract.json";
import deleteCard from "../nodes/v1/trello/delete-card/delete-card";
import deleteCardContract from "../nodes/v1/trello/delete-card/delete-card.contract.json";
import addChecklist from "../nodes/v1/trello/add-checklist/add-checklist";
import addChecklistContract from "../nodes/v1/trello/add-checklist/add-checklist.contract.json";
import attachLink from "../nodes/v1/trello/attach-link/attach-link";
import attachLinkContract from "../nodes/v1/trello/attach-link/attach-link.contract.json";
import listBoards from "../nodes/v1/trello/list-boards/list-boards";
import listBoardsContract from "../nodes/v1/trello/list-boards/list-boards.contract.json";
import listLists from "../nodes/v1/trello/list-lists/list-lists";
import listListsContract from "../nodes/v1/trello/list-lists/list-lists.contract.json";
import verifyWebhook from "../nodes/v1/trello/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/trello/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { key: "fake-trello-key", token: "fake-trello-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { trello: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("trello/get-card@1", () => {
  const input = { cardId: "c1" };

  test("GET /1/cards/c1: what it sends and what it answers", async () => {
    const out = await getCard(input as any, ctx());
    expect(out).toEqual({ id: "c1", name: "Ship", description: "", listId: "l1", boardId: "b1", due: null, dueComplete: false, closed: false, labels: [ "red" ], memberIds: [ "m1" ], url: "https://trello.com/c/1", lastActivity: "2026-12-01T00:00:00.000Z" } as any);
    fits(out, getCardContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/1/cards/c1");
  });
});

describe("trello/delete-card@1", () => {
  const input = { cardId: "c1" };

  test("DELETE /1/cards/c1: what it sends and what it answers", async () => {
    const out = await deleteCard(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteCardContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/1/cards/c1");
  });

  test("already gone: no error", async () => {
    expect(await deleteCard({ cardId: "c9" }, ctx())).toEqual({ deleted: false });
  });
});

describe("trello/add-checklist@1", () => {
  const input = { cardId: "c1", name: "Launch", items: [ "Test", "Tell" ] };

  test("POST /1/checklists/k1/checkItems: what it sends and what it answers", async () => {
    const out = await addChecklist(input as any, ctx());
    expect(out).toEqual({ status: "created", checklistId: "k1" } as any);
    fits(out, addChecklistContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/1/checklists/k1/checkItems");
    expect(req.body).toEqual({ name: "Tell" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addChecklist(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addChecklistContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("trello/attach-link@1", () => {
  const input = { cardId: "c1", url: "https://example.com" };

  test("POST /1/cards/c1/attachments: what it sends and what it answers", async () => {
    const out = await attachLink(input as any, ctx());
    expect(out).toEqual({ status: "created", attachmentId: "at1" } as any);
    fits(out, attachLinkContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/1/cards/c1/attachments");
    expect(req.body).toEqual({ url: "https://example.com" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await attachLink(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, attachLinkContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("trello/list-boards@1", () => {
  const input = {};

  test("GET /1/members/me/boards: what it sends and what it answers", async () => {
    const out = await listBoards(input as any, ctx());
    expect(out).toEqual({ boards: [ { id: "b1", name: "Work", url: "https://trello.com/b/1" } ] } as any);
    fits(out, listBoardsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/1/members/me/boards");
    expect(Object.fromEntries(req.query)).toEqual({ filter: "open", fields: "name,shortUrl" });
  });
});

describe("trello/list-lists@1", () => {
  const input = { boardId: "b1" };

  test("GET /1/boards/b1/lists: what it sends and what it answers", async () => {
    const out = await listLists(input as any, ctx());
    expect(out).toEqual({ lists: [ { id: "l1", name: "To do" } ] } as any);
    fits(out, listListsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/1/boards/b1/lists");
  });
});

describe("trello/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { trello: { appSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"LlNnk7Biz9xM7obz0gokU0AqNh8=","callbackUrl":"https://example.com/trello","body":"{\"action\":{\"type\":\"updateCard\",\"id\":\"a1\"},\"model\":{\"id\":\"b1\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"updateCard","event":{"action":{"type":"updateCard","id":"a1"},"model":{"id":"b1"}}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("appSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getCard, { cardId: "c1" }, getCardContract, "/1/cards/c1"],
  [deleteCard, { cardId: "c1" }, deleteCardContract, "/1/cards/c1"],
  [addChecklist, { cardId: "c1", name: "Launch", items: [ "Test", "Tell" ] }, addChecklistContract, "/1/checklists/k1/checkItems"],
  [attachLink, { cardId: "c1", url: "https://example.com" }, attachLinkContract, "/1/cards/c1/attachments"],
  [listBoards, {}, listBoardsContract, "/1/members/me/boards"],
  [listLists, { boardId: "b1" }, listListsContract, "/1/boards/b1/lists"],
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
    if (status === 404 && ["trello/delete-card@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { trello: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
