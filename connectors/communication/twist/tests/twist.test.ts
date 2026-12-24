// The twist nodes against the fake Twist: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createThread from "../nodes/v1/twist/create-thread/create-thread";
import createThreadContract from "../nodes/v1/twist/create-thread/create-thread.contract.json";
import addComment from "../nodes/v1/twist/add-comment/add-comment";
import addCommentContract from "../nodes/v1/twist/add-comment/add-comment.contract.json";
import listThreads from "../nodes/v1/twist/list-threads/list-threads";
import listThreadsContract from "../nodes/v1/twist/list-threads/list-threads.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-twist-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { twist: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("twist/create-thread@1", () => {
  const input = { channelId: "6984", title: "Deploys", content: "Done", recipients: [ 10 ] };

  test("POST /threads/add: what it sends and what it answers", async () => {
    const out = await createThread(input as any, ctx());
    expect(out).toEqual({ status: "created", thread: { id: "32038", title: "Deploys", content: "Done", channelId: "6984", creatorId: "1", comments: 2 } } as any);
    fits(out, createThreadContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/threads/add");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ channel_id: "6984", title: "Deploys", content: "Done", recipients: "[10]" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createThread(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createThreadContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("twist/add-comment@1", () => {
  const input = { threadId: "32038", content: "OK", action: "close" };

  test("POST /comments/add: what it sends and what it answers", async () => {
    const out = await addComment(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "206113" } as any);
    fits(out, addCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/comments/add");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ thread_id: "32038", content: "OK", thread_action: "close" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await addComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, addCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("twist/list-threads@1", () => {
  const input = { channelId: "6984" };

  test("GET /threads/get: what it sends and what it answers", async () => {
    const out = await listThreads(input as any, ctx());
    expect(out).toEqual({ threads: [ { id: "32038", title: "Deploys", content: "Done", channelId: "6984", creatorId: "1", comments: 2 } ] } as any);
    fits(out, listThreadsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/threads/get");
    expect(Object.fromEntries(req.query)).toEqual({ channel_id: "6984", limit: "20" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createThread, { channelId: "6984", title: "Deploys", content: "Done", recipients: [ 10 ] }, createThreadContract, "/threads/add"],
  [addComment, { threadId: "32038", content: "OK", action: "close" }, addCommentContract, "/comments/add"],
  [listThreads, { channelId: "6984" }, listThreadsContract, "/threads/get"],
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
    const e: any = await run(input, ctx({ connections: { twist: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
