// The trello nodes against the fake Trello: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createCard from "../nodes/v1/trello/create-card/create-card";
import createCardContract from "../nodes/v1/trello/create-card/create-card.contract.json";
import updateCard from "../nodes/v1/trello/update-card/update-card";
import updateCardContract from "../nodes/v1/trello/update-card/update-card.contract.json";
import listCards from "../nodes/v1/trello/list-cards/list-cards";
import listCardsContract from "../nodes/v1/trello/list-cards/list-cards.contract.json";
import addComment from "../nodes/v1/trello/add-comment/add-comment";
import addCommentContract from "../nodes/v1/trello/add-comment/add-comment.contract.json";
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

describe("trello/create-card@1", () => {
  const input = { listId: "l1", name: "Call Ada", position: "top" };

  test("POST /1/cards: what it sends and what it answers", async () => {
    const out = await createCard(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "c1", url: "https://trello.com/c/c1" } as any);
    fits(out, createCardContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/1/cards");
    expect(req.body).toEqual({ idList: "l1", name: "Call Ada", pos: "top" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createCard(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createCardContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("trello/update-card@1", () => {
  const input = { cardId: "c1", listId: "l1" };

  test("PUT /1/cards/c1: what it sends and what it answers", async () => {
    const out = await updateCard(input as any, ctx());
    expect(out).toEqual({ id: "c1", listId: "l1", archived: false, url: "https://trello.com/c/c1" } as any);
    fits(out, updateCardContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/1/cards/c1");
    expect(req.body).toEqual({ idList: "l1" });
  });
});

describe("trello/list-cards@1", () => {
  const input = { boardId: "b1" };

  test("GET /1/boards/b1/cards: what it sends and what it answers", async () => {
    const out = await listCards(input as any, ctx());
    expect(out).toEqual({ cards: [ { id: "c1", name: "Call Ada", description: "", listId: "l1", due: null, url: "https://trello.com/c/c1" } ] } as any);
    fits(out, listCardsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/1/boards/b1/cards");
  });

  test("a list's cards", async () => {
    await listCards({ listId: "l1" }, ctx());
    expect(fake.requests[0]!.path).toBe("/1/lists/l1/cards");
  });
});

describe("trello/add-comment@1", () => {
  const input = { cardId: "c1", text: "Done" };

  test("POST /1/cards/c1/actions/comments: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "a1" } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/1/cards/c1/actions/comments");
    expect(req.body).toEqual({ text: "Done" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createCard, { listId: "l1", name: "Call Ada", position: "top" }, createCardContract, "/1/cards"],
  [updateCard, { cardId: "c1", listId: "l1" }, updateCardContract, "/1/cards/c1"],
  [listCards, { boardId: "b1" }, listCardsContract, "/1/boards/b1/cards"],
  [addComment, { cardId: "c1", text: "Done" }, addCommentContract, "/1/cards/c1/actions/comments"],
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
