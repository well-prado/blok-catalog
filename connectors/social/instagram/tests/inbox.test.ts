// The instagram nodes against the fake Instagram: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/inbox";
import listComments from "../nodes/v1/instagram/list-comments/list-comments";
import listCommentsContract from "../nodes/v1/instagram/list-comments/list-comments.contract.json";
import replyComment from "../nodes/v1/instagram/reply-comment/reply-comment";
import replyCommentContract from "../nodes/v1/instagram/reply-comment/reply-comment.contract.json";
import sendMessage from "../nodes/v1/instagram/send-message/send-message";
import sendMessageContract from "../nodes/v1/instagram/send-message/send-message.contract.json";
import confirmWebhook from "../nodes/v1/instagram/confirm-webhook/confirm-webhook";
import confirmWebhookContract from "../nodes/v1/instagram/confirm-webhook/confirm-webhook.contract.json";
import verifyWebhook from "../nodes/v1/instagram/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/instagram/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-instagram-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { instagram: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("instagram/list-comments@1", () => {
  const input = { mediaId: "m1" };

  test("GET /m1/comments: what it sends and what it answers", async () => {
    const out = await listComments(input as any, ctx());
    expect(out).toEqual({ comments: [ { id: "c1", text: "Nice", username: "bia", createdAt: "2026-12-01T00:00:00+0000", likes: 1 } ], cursor: null } as any);
    fits(out, listCommentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/m1/comments");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id,text,username,timestamp,like_count", limit: "25" });
  });
});

describe("instagram/reply-comment@1", () => {
  const input = { commentId: "c1", text: "Thanks!" };

  test("POST /c1/replies: what it sends and what it answers", async () => {
    const out = await replyComment(input as any, ctx());
    expect(out).toEqual({ status: "created", commentId: "c2" } as any);
    fits(out, replyCommentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/c1/replies");
    expect(req.body).toEqual({ message: "Thanks!" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await replyComment(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, replyCommentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("instagram/send-message@1", () => {
  const input = { commentId: "c1", text: "Hi" };

  test("POST /me/messages: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "m1" } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/me/messages");
    expect(req.body).toEqual({ recipient: { comment_id: "c1" }, message: { text: "Hi" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("instagram/confirm-webhook@1", () => {
  const query = {"hub.mode":"subscribe","hub.verify_token":"fake-verify","hub.challenge":"1158201444"};
  const c = ctx({ connections: { "instagram": { verifyToken: "fake-verify" } } });

  test("the right token: the challenge, as plain text", async () => {
    const out = await confirmWebhook({ query }, c);
    expect(out).toEqual({"$http":{"status":200,"headers":{"content-type":"text/plain","x-content-type-options":"nosniff"},"rawText":"1158201444"}});
    fits(out, confirmWebhookContract.output);
  });

  test("another token: forbidden; another GET: invalid_input; no token: a configuration error", async () => {
    const code = (q: any) => confirmWebhook({ query: q }, c).catch((e: any) => e.code);
    expect(await code({ ...query, "hub.verify_token": "x" })).toBe("forbidden");
    expect(await code({})).toBe("invalid_input");
    const e: any = await confirmWebhook({ query }, ctx()).catch((e) => e);
    expect(e.message).toContain("verifyToken");
  });
});

describe("instagram/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { instagram: { appSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha256=d0e7b7a9a611ad9c3e9d3b713a8679219117f433aed3efc7f6904f69e1dd41f7","body":"{\"object\":\"instagram\",\"entry\":[{\"id\":\"17\",\"time\":1770000000,\"changes\":[{\"field\":\"comments\",\"value\":{\"id\":\"c1\",\"text\":\"Hi\"}}]}]}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"object":"instagram","events":[{"accountId":"17","at":1770000000000,"kind":"comments","value":{"id":"c1","text":"Hi"}}]} as any);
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
  [listComments, { mediaId: "m1" }, listCommentsContract, "/m1/comments"],
  [replyComment, { commentId: "c1", text: "Thanks!" }, replyCommentContract, "/c1/replies"],
  [sendMessage, { commentId: "c1", text: "Hi" }, sendMessageContract, "/me/messages"],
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
    const e: any = await run(input, ctx({ connections: { instagram: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
