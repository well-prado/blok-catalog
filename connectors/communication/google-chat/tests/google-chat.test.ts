// The google-chat nodes against the fake the Google Chat API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import postMessage from "../nodes/v1/google-chat/post-message/post-message";
import postMessageContract from "../nodes/v1/google-chat/post-message/post-message.contract.json";
import listSpaces from "../nodes/v1/google-chat/list-spaces/list-spaces";
import listSpacesContract from "../nodes/v1/google-chat/list-spaces/list-spaces.contract.json";
import listMessages from "../nodes/v1/google-chat/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/google-chat/list-messages/list-messages.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-chat-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-chat/post-message@1", () => {
  const input = { channel: "spaces/A1", text: "Deploy done", threadId: "deploys" };

  test("POST /v1/spaces/A1/messages: what it sends and what it answers", async () => {
    const out = await postMessage(input as any, ctx());
    expect(out).toEqual({ id: "spaces/A1/messages/m1", provider: "google-chat", threadId: "spaces/A1/threads/t1" } as any);
    fits(out, postMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/spaces/A1/messages");
    expect(Object.fromEntries(req.query)).toEqual({ requestId: "86dbfae4c92cd3869c30e7e9d1625918", messageReplyOption: "REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD" });
    expect(req.body).toEqual({ text: "Deploy done", thread: { threadKey: "deploys" } });
  });
});

describe("google-chat/list-spaces@1", () => {
  const input = {};

  test("GET /v1/spaces: what it sends and what it answers", async () => {
    const out = await listSpaces(input as any, ctx());
    expect(out).toEqual({ spaces: [ { id: "spaces/A1", name: "Ops", kind: "SPACE" } ], nextPageToken: null } as any);
    fits(out, listSpacesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/spaces");
    expect(Object.fromEntries(req.query)).toEqual({ pageSize: "100" });
  });
});

describe("google-chat/list-messages@1", () => {
  const input = { channel: "A1" };

  test("GET /v1/spaces/A1/messages: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: "spaces/A1/messages/m1", text: "Hi", senderId: "users/1", threadId: "spaces/A1/threads/t1", createdAt: "2026-12-24T10:00:00Z" } ], nextPageToken: null } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/spaces/A1/messages");
    expect(Object.fromEntries(req.query)).toEqual({ pageSize: "25", orderBy: "createTime DESC" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [postMessage, { channel: "spaces/A1", text: "Deploy done", threadId: "deploys" }, postMessageContract, "/v1/spaces/A1/messages"],
  [listSpaces, {}, listSpacesContract, "/v1/spaces"],
  [listMessages, { channel: "A1" }, listMessagesContract, "/v1/spaces/A1/messages"],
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
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
