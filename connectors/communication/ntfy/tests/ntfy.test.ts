// The ntfy nodes against the fake ntfy: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import publishMessage from "../nodes/v1/ntfy/publish-message/publish-message";
import publishMessageContract from "../nodes/v1/ntfy/publish-message/publish-message.contract.json";
import publishFile from "../nodes/v1/ntfy/publish-file/publish-file";
import publishFileContract from "../nodes/v1/ntfy/publish-file/publish-file.contract.json";
import listMessages from "../nodes/v1/ntfy/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/ntfy/list-messages/list-messages.contract.json";
import deleteMessage from "../nodes/v1/ntfy/delete-message/delete-message";
import deleteMessageContract from "../nodes/v1/ntfy/delete-message/delete-message.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { ntfy: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("ntfy/publish-message@1", () => {
  const input = { topic: "loja", message: "oi", title: "Pedido", priority: 4, tags: [ "tada" ], sequenceId: "s1", openUrl: "https://example.com/42", sendAt: "2026-02-02T02:40:00Z", buttons: [ { label: "Ver", url: "https://example.com/42" } ] };

  test("POST /: what it sends and what it answers", async () => {
    const out = await publishMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "m1", sequenceId: "s1" } as any);
    fits(out, publishMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/");
    expect(req.body).toEqual({ topic: "loja", message: "oi", title: "Pedido", priority: 4, tags: [ "tada" ], sequence_id: "s1", click: "https://example.com/42", delay: "1770000000", actions: [ { action: "view", label: "Ver", url: "https://example.com/42" } ] });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await publishMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, publishMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a token, a user, or nobody", async () => {
    const as = (conn: object) => ctx({ connections: { ntfy: { ...conn, apiBase: fake.url } } });
    await publishMessage({ topic: "loja", message: "oi" }, as({ accessToken: "tk_fake" }));
    await publishMessage({ topic: "loja", message: "oi" }, as({ username: "u", password: "p" }));
    await publishMessage({ topic: "loja", message: "oi" }, as({}));
    expect(fake.requests.map((r) => r.headers.get("authorization"))).toEqual(["Bearer tk_fake", "Basic dTpw", null]);
  });
});

describe("ntfy/publish-file@1", () => {
  const input = { topic: "loja", filename: "ação.txt", contentBase64: "b2k=", message: "Olá", tags: [ "a", "b" ] };

  test("PUT /loja: what it sends and what it answers", async () => {
    const out = await publishFile(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "m2", sequenceId: "m2", fileUrl: "https://ntfy.sh/file/m2.txt" } as any);
    fits(out, publishFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/loja");
    expect(Object.fromEntries(req.query)).toEqual({ filename: "ação.txt", message: "Olá", tags: "a,b" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await publishFile(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, publishFileContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("ntfy/list-messages@1", () => {
  const input = { topic: "loja", since: "2026-02-02T02:40:00Z" };

  test("GET /loja/json: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: "m1", sequenceId: "s1", topic: "loja", title: "Pedido", message: "oi", priority: 4, tags: [ "tada" ], openUrl: "https://example.com/42", fileUrl: null, at: "2026-02-02T02:40:00.000Z" } ] } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/loja/json");
    expect(Object.fromEntries(req.query)).toEqual({ poll: "1", since: "1770000000" });
  });
});

describe("ntfy/delete-message@1", () => {
  const input = { topic: "loja", sequenceId: "s1" };

  test("DELETE /loja/s1: what it sends and what it answers", async () => {
    const out = await deleteMessage(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/loja/s1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [publishMessage, { topic: "loja", message: "oi", title: "Pedido", priority: 4, tags: [ "tada" ], sequenceId: "s1", openUrl: "https://example.com/42", sendAt: "2026-02-02T02:40:00Z", buttons: [ { label: "Ver", url: "https://example.com/42" } ] }, publishMessageContract, "/"],
  [publishFile, { topic: "loja", filename: "ação.txt", contentBase64: "b2k=", message: "Olá", tags: [ "a", "b" ] }, publishFileContract, "/loja"],
  [listMessages, { topic: "loja", since: "2026-02-02T02:40:00Z" }, listMessagesContract, "/loja/json"],
  [deleteMessage, { topic: "loja", sequenceId: "s1" }, deleteMessageContract, "/loja/s1"],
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
});
