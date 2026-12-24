// The facebook-pages nodes against the fake Facebook: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/inbox";
import listComments from "../nodes/v1/facebook-pages/list-comments/list-comments";
import listCommentsContract from "../nodes/v1/facebook-pages/list-comments/list-comments.contract.json";
import deletePost from "../nodes/v1/facebook-pages/delete-post/delete-post";
import deletePostContract from "../nodes/v1/facebook-pages/delete-post/delete-post.contract.json";
import sendMessage from "../nodes/v1/facebook-pages/send-message/send-message";
import sendMessageContract from "../nodes/v1/facebook-pages/send-message/send-message.contract.json";
import confirmWebhook from "../nodes/v1/facebook-pages/confirm-webhook/confirm-webhook";
import confirmWebhookContract from "../nodes/v1/facebook-pages/confirm-webhook/confirm-webhook.contract.json";
import verifyWebhook from "../nodes/v1/facebook-pages/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/facebook-pages/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-facebook-pages-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "facebook-pages": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("facebook-pages/list-comments@1", () => {
  const input = { postId: "1_2" };

  test("GET /1_2/comments: what it sends and what it answers", async () => {
    const out = await listComments(input as any, ctx());
    expect(out).toEqual({ comments: [ { id: "c1", text: "Nice", author: "Bia", authorId: "9", createdAt: "2026-12-01T00:00:00+0000", replies: 0 } ], cursor: null } as any);
    fits(out, listCommentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/1_2/comments");
    expect(Object.fromEntries(req.query)).toEqual({ fields: "id,message,from,created_time,comment_count", order: "reverse_chronological", limit: "25" });
  });
});

describe("facebook-pages/delete-post@1", () => {
  const input = { postId: "1_2" };

  test("DELETE /1_2: what it sends and what it answers", async () => {
    const out = await deletePost(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deletePostContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/1_2");
  });
});

describe("facebook-pages/send-message@1", () => {
  const input = { recipientId: "9", text: "Hi" };

  test("POST /me/messages: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "m1" } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/me/messages");
    expect(req.body).toEqual({ recipient: { id: "9" }, messaging_type: "RESPONSE", message: { text: "Hi" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("facebook-pages/confirm-webhook@1", () => {
  const query = {"hub.mode":"subscribe","hub.verify_token":"fake-verify","hub.challenge":"1158201444"};
  const c = ctx({ connections: { "facebook-pages": { verifyToken: "fake-verify" } } });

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

describe("facebook-pages/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { "facebook-pages": { appSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"sha256=bf283d42c3473f1f970abdb492288bfad6c4d84bcd5c6570182c2f3faf8a2baf","body":"{\"object\":\"page\",\"entry\":[{\"id\":\"1\",\"time\":1770000000,\"changes\":[{\"field\":\"feed\",\"value\":{\"item\":\"comment\"}}]},{\"id\":\"1\",\"time\":1770000000000,\"messaging\":[{\"timestamp\":1770000000001,\"sender\":{\"id\":\"9\"},\"message\":{\"text\":\"Hi\"}}]}]}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"object":"page","events":[{"accountId":"1","at":1770000000000,"kind":"feed","value":{"item":"comment"}},{"accountId":"1","at":1770000000001,"kind":"message","value":{"timestamp":1770000000001,"sender":{"id":"9"},"message":{"text":"Hi"}}}]} as any);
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
  [listComments, { postId: "1_2" }, listCommentsContract, "/1_2/comments"],
  [deletePost, { postId: "1_2" }, deletePostContract, "/1_2"],
  [sendMessage, { recipientId: "9", text: "Hi" }, sendMessageContract, "/me/messages"],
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
    const e: any = await run(input, ctx({ connections: { "facebook-pages": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
