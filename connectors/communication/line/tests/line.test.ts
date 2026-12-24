// The line nodes against the fake LINE: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import pushMessage from "../nodes/v1/line/push-message/push-message";
import pushMessageContract from "../nodes/v1/line/push-message/push-message.contract.json";
import multicastMessage from "../nodes/v1/line/multicast-message/multicast-message";
import multicastMessageContract from "../nodes/v1/line/multicast-message/multicast-message.contract.json";
import broadcastMessage from "../nodes/v1/line/broadcast-message/broadcast-message";
import broadcastMessageContract from "../nodes/v1/line/broadcast-message/broadcast-message.contract.json";
import replyMessage from "../nodes/v1/line/reply-message/reply-message";
import replyMessageContract from "../nodes/v1/line/reply-message/reply-message.contract.json";
import getProfile from "../nodes/v1/line/get-profile/get-profile";
import getProfileContract from "../nodes/v1/line/get-profile/get-profile.contract.json";
import downloadContent from "../nodes/v1/line/download-content/download-content";
import downloadContentContract from "../nodes/v1/line/download-content/download-content.contract.json";
import getQuota from "../nodes/v1/line/get-quota/get-quota";
import getQuotaContract from "../nodes/v1/line/get-quota/get-quota.contract.json";
import verifyWebhook from "../nodes/v1/line/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/line/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-line-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { line: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("line/push-message@1", () => {
  const input = { to: "U1", text: "Oi", messages: [ { type: "sticker", packageId: "446", stickerId: "1988" } ], silent: true };

  test("POST /v2/bot/message/push: what it sends and what it answers", async () => {
    const out = await pushMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageIds: [ "m1", "m2" ] } as any);
    fits(out, pushMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/bot/message/push");
    expect(req.body).toEqual({ to: "U1", messages: [ { type: "text", text: "Oi" }, { type: "sticker", packageId: "446", stickerId: "1988" } ], notificationDisabled: true });
  });

  test("the same step has the same retry key, another step another", async () => {
    await pushMessage(input as any, ctx());
    await pushMessage(input as any, ctx({ attempt: 2, stepStarts: 2 }));
    await pushMessage(input as any, ctx({ stepKey: "run_2:step" }));
    const keys = fake.requests.map((r) => r.headers.get("x-line-retry-key"));
    expect(keys[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(keys[1]).toBe(keys[0]!);
    expect(keys[2]).not.toBe(keys[0]!);
  });

  test("a retry of a message LINE has taken: sent, not a conflict", async () => {
    fake.script({ path: "/v2/bot/message/push", status: 409, headers: { "x-line-accepted-request-id": "req-1" }, body: { message: "The retry key is already accepted", sentMessages: [{ id: "m1" }] } });
    expect(await pushMessage(input as any, ctx())).toEqual({ status: "sent", messageIds: ["m1"] });
  });
});

describe("line/multicast-message@1", () => {
  const input = { to: [ "U1", "U2" ], text: "Oi" };

  test("POST /v2/bot/message/multicast: what it sends and what it answers", async () => {
    const out = await multicastMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent" } as any);
    fits(out, multicastMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/bot/message/multicast");
    expect(req.body).toEqual({ to: [ "U1", "U2" ], messages: [ { type: "text", text: "Oi" } ] });
  });
});

describe("line/broadcast-message@1", () => {
  const input = { text: "Oi" };

  test("POST /v2/bot/message/broadcast: what it sends and what it answers", async () => {
    const out = await broadcastMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent" } as any);
    fits(out, broadcastMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/bot/message/broadcast");
    expect(req.body).toEqual({ messages: [ { type: "text", text: "Oi" } ] });
  });
});

describe("line/reply-message@1", () => {
  const input = { replyToken: "r1", text: "Oi" };

  test("POST /v2/bot/message/reply: what it sends and what it answers", async () => {
    const out = await replyMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageIds: [ "m3" ] } as any);
    fits(out, replyMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/bot/message/reply");
    expect(req.body).toEqual({ replyToken: "r1", messages: [ { type: "text", text: "Oi" } ] });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await replyMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, replyMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("line/get-profile@1", () => {
  const input = { userId: "U1" };

  test("GET /v2/bot/profile/U1: what it sends and what it answers", async () => {
    const out = await getProfile(input as any, ctx());
    expect(out).toEqual({ userId: "U1", name: "Taro", pictureUrl: null, statusMessage: null, language: "ja" } as any);
    fits(out, getProfileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/bot/profile/U1");
  });
});

describe("line/download-content@1", () => {
  const input = { messageId: "m1" };

  test("GET /v2/bot/message/m1/content: what it sends and what it answers", async () => {
    const out = await downloadContent(input as any, ctx());
    expect(out).toEqual({ contentType: "image/jpeg", size: 5, contentBase64: "aGVsbG8=" } as any);
    fits(out, downloadContentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/bot/message/m1/content");
  });

  test("a file LINE is still preparing: upstream_unavailable, tried again later", async () => {
    fake.script({ path: "/v2/bot/message/m1/content", status: 202, body: "" });
    expect((await failure(downloadContent(input, ctx()), downloadContentContract, conn)).code).toBe("upstream_unavailable");
  });
});

describe("line/get-quota@1", () => {
  const input = {};

  test("GET /v2/bot/message/quota/consumption: what it sends and what it answers", async () => {
    const out = await getQuota(input as any, ctx());
    expect(out).toEqual({ limit: 1000, used: 42 } as any);
    fits(out, getQuotaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/bot/message/quota/consumption");
  });
});

describe("line/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { line: { channelSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"1Z/Q8TBsZlbFlf000DzOMvd7x5k93u9FHob2X4UMi+4=","body":"{\"destination\":\"Ubot\",\"events\":[{\"type\":\"message\",\"webhookEventId\":\"01H\",\"deliveryContext\":{\"isRedelivery\":false},\"timestamp\":1770000000000,\"source\":{\"type\":\"user\",\"userId\":\"U1\"},\"replyToken\":\"r1\",\"message\":{\"id\":\"m1\",\"type\":\"text\",\"text\":\"Oi\"}},{\"type\":\"follow\",\"webhookEventId\":\"01J\",\"deliveryContext\":{\"isRedelivery\":true},\"timestamp\":1770000000001,\"source\":{\"type\":\"user\",\"userId\":\"U2\"},\"replyToken\":\"r2\"}]}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"events":[{"eventId":"01H","type":"message","redelivered":false,"at":"2026-02-02T02:40:00.000Z","userId":"U1","chatId":"U1","replyToken":"r1","messageId":"m1","messageType":"text","text":"Oi","event":{"type":"message","webhookEventId":"01H","deliveryContext":{"isRedelivery":false},"timestamp":1770000000000,"source":{"type":"user","userId":"U1"},"replyToken":"r1","message":{"id":"m1","type":"text","text":"Oi"}}},{"eventId":"01J","type":"follow","redelivered":true,"at":"2026-02-02T02:40:00.001Z","userId":"U2","chatId":"U2","replyToken":"r2","messageId":null,"messageType":null,"text":null,"event":{"type":"follow","webhookEventId":"01J","deliveryContext":{"isRedelivery":true},"timestamp":1770000000001,"source":{"type":"user","userId":"U2"},"replyToken":"r2"}}]} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("channelSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [pushMessage, { to: "U1", text: "Oi", messages: [ { type: "sticker", packageId: "446", stickerId: "1988" } ], silent: true }, pushMessageContract, "/v2/bot/message/push"],
  [multicastMessage, { to: [ "U1", "U2" ], text: "Oi" }, multicastMessageContract, "/v2/bot/message/multicast"],
  [broadcastMessage, { text: "Oi" }, broadcastMessageContract, "/v2/bot/message/broadcast"],
  [replyMessage, { replyToken: "r1", text: "Oi" }, replyMessageContract, "/v2/bot/message/reply"],
  [getProfile, { userId: "U1" }, getProfileContract, "/v2/bot/profile/U1"],
  [downloadContent, { messageId: "m1" }, downloadContentContract, "/v2/bot/message/m1/content"],
  [getQuota, {}, getQuotaContract, "/v2/bot/message/quota/consumption"],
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
    const e: any = await run(input, ctx({ connections: { line: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
