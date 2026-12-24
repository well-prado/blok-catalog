// The blotato nodes against the fake Blotato: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listAccounts from "../nodes/v1/blotato/list-accounts/list-accounts";
import listAccountsContract from "../nodes/v1/blotato/list-accounts/list-accounts.contract.json";
import listSubaccounts from "../nodes/v1/blotato/list-subaccounts/list-subaccounts";
import listSubaccountsContract from "../nodes/v1/blotato/list-subaccounts/list-subaccounts.contract.json";
import publishPost from "../nodes/v1/blotato/publish-post/publish-post";
import publishPostContract from "../nodes/v1/blotato/publish-post/publish-post.contract.json";
import getPost from "../nodes/v1/blotato/get-post/get-post";
import getPostContract from "../nodes/v1/blotato/get-post/get-post.contract.json";
import listScheduled from "../nodes/v1/blotato/list-scheduled/list-scheduled";
import listScheduledContract from "../nodes/v1/blotato/list-scheduled/list-scheduled.contract.json";
import cancelScheduled from "../nodes/v1/blotato/cancel-scheduled/cancel-scheduled";
import cancelScheduledContract from "../nodes/v1/blotato/cancel-scheduled/cancel-scheduled.contract.json";
import uploadMedia from "../nodes/v1/blotato/upload-media/upload-media";
import uploadMediaContract from "../nodes/v1/blotato/upload-media/upload-media.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-blotato-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { blotato: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("blotato/list-accounts@1", () => {
  const input = { platform: "twitter" };

  test("GET /users/me/accounts: what it sends and what it answers", async () => {
    const out = await listAccounts(input as any, ctx());
    expect(out).toEqual({ accounts: [ { accountId: "98432", platform: "twitter", username: "loja", name: "Loja" } ] } as any);
    fits(out, listAccountsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/users/me/accounts");
    expect(Object.fromEntries(req.query)).toEqual({ platform: "twitter" });
  });
});

describe("blotato/list-subaccounts@1", () => {
  const input = { accountId: "98433" };

  test("GET /users/me/accounts/98433/subaccounts: what it sends and what it answers", async () => {
    const out = await listSubaccounts(input as any, ctx());
    expect(out).toEqual({ subaccounts: [ { id: "123", name: "Loja" } ] } as any);
    fits(out, listSubaccountsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/users/me/accounts/98433/subaccounts");
  });
});

describe("blotato/publish-post@1", () => {
  const input = { accountId: "98433", platform: "facebook", text: "Oi", target: { pageId: "123" }, scheduledAt: "2026-02-01T10:00:00-03:00" };

  test("POST /posts: what it sends and what it answers", async () => {
    const out = await publishPost(input as any, ctx());
    expect(out).toEqual({ status: "created", postId: "s1" } as any);
    fits(out, publishPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/posts");
    expect(req.body).toEqual({ post: { accountId: "98433", content: { text: "Oi", mediaUrls: [], platform: "facebook" }, target: { pageId: "123", targetType: "facebook" } }, scheduledTime: "2026-02-01T10:00:00-03:00" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await publishPost(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, publishPostContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a thread: each post with its own media", async () => {
    await publishPost({ accountId: "1", platform: "twitter", text: "1/2", thread: [{ text: "2/2" }] }, ctx());
    expect(fake.requests.at(-1)!.body.post.content).toEqual({ text: "1/2", mediaUrls: [], platform: "twitter", additionalPosts: [{ text: "2/2", mediaUrls: [] }] });
  });
});

describe("blotato/get-post@1", () => {
  const input = { postId: "s1" };

  test("GET /posts/s1: what it sends and what it answers", async () => {
    const out = await getPost(input as any, ctx());
    expect(out).toEqual({ postId: "s1", state: "published", url: "https://x.com/loja/status/1", scheduledAt: null, error: null } as any);
    fits(out, getPostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/posts/s1");
  });
});

describe("blotato/list-scheduled@1", () => {
  const input = { limit: 10 };

  test("GET /schedules: what it sends and what it answers", async () => {
    const out = await listScheduled(input as any, ctx());
    expect(out).toEqual({ posts: [ { scheduleId: "sch_1", at: "2026-01-01T00:00:00Z", accountId: "98432", platform: "twitter", text: "Oi" } ], nextCursor: "c1" } as any);
    fits(out, listScheduledContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/schedules");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "10" });
  });
});

describe("blotato/cancel-scheduled@1", () => {
  const input = { scheduleId: "sch_1" };

  test("DELETE /schedules/sch_1: what it sends and what it answers", async () => {
    const out = await cancelScheduled(input as any, ctx());
    expect(out).toEqual({ status: "canceled" } as any);
    fits(out, cancelScheduledContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/schedules/sch_1");
  });
});

describe("blotato/upload-media@1", () => {
  const input = { filename: "a.jpg", contentType: "image/jpeg", contentBase64: "aGk=" };

  test("PUT /upload/sign/a.jpg: what it sends and what it answers", async () => {
    const out = await uploadMedia(input as any, ctx());
    expect(out).toEqual({ url: "https://database.blotato.io/a.jpg" } as any);
    fits(out, uploadMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/upload/sign/a.jpg");
    expect(req.headers.get("content-type")).toBe("image/jpeg");
  });

  test("the storage gets no API key, and its refusal is said", async () => {
    await uploadMedia(input, ctx());
    expect(fake.requests.at(-1)!.headers.get("blotato-api-key")).toBeNull();
    fake.script({ path: "/upload/sign/a.jpg", status: 400, body: {} });
    expect((await failure(uploadMedia(input, ctx()), uploadMediaContract, conn)).code).toBe("upstream_unavailable");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listAccounts, { platform: "twitter" }, listAccountsContract, "/users/me/accounts"],
  [listSubaccounts, { accountId: "98433" }, listSubaccountsContract, "/users/me/accounts/98433/subaccounts"],
  [publishPost, { accountId: "98433", platform: "facebook", text: "Oi", target: { pageId: "123" }, scheduledAt: "2026-02-01T10:00:00-03:00" }, publishPostContract, "/posts"],
  [getPost, { postId: "s1" }, getPostContract, "/posts/s1"],
  [listScheduled, { limit: 10 }, listScheduledContract, "/schedules"],
  [cancelScheduled, { scheduleId: "sch_1" }, cancelScheduledContract, "/schedules/sch_1"],
  [uploadMedia, { filename: "a.jpg", contentType: "image/jpeg", contentBase64: "aGk=" }, uploadMediaContract, "/media/uploads"],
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
    const e: any = await run(input, ctx({ connections: { blotato: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
