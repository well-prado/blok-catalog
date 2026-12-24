// The waha nodes against the fake WAHA: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendText from "../nodes/v1/waha/send-text/send-text";
import sendTextContract from "../nodes/v1/waha/send-text/send-text.contract.json";
import sendMedia from "../nodes/v1/waha/send-media/send-media";
import sendMediaContract from "../nodes/v1/waha/send-media/send-media.contract.json";
import checkNumber from "../nodes/v1/waha/check-number/check-number";
import checkNumberContract from "../nodes/v1/waha/check-number/check-number.contract.json";
import startSession from "../nodes/v1/waha/start-session/start-session";
import startSessionContract from "../nodes/v1/waha/start-session/start-session.contract.json";
import getSession from "../nodes/v1/waha/get-session/get-session";
import getSessionContract from "../nodes/v1/waha/get-session/get-session.contract.json";
import getQrCode from "../nodes/v1/waha/get-qr-code/get-qr-code";
import getQrCodeContract from "../nodes/v1/waha/get-qr-code/get-qr-code.contract.json";
import listMessages from "../nodes/v1/waha/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/waha/list-messages/list-messages.contract.json";
import markSeen from "../nodes/v1/waha/mark-seen/mark-seen";
import markSeenContract from "../nodes/v1/waha/mark-seen/mark-seen.contract.json";
import verifyWebhook from "../nodes/v1/waha/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/waha/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-waha-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { waha: { ...conn, serverUrl: fake.url } },
  ...over,
});

describe("waha/send-text@1", () => {
  const input = { chatId: "5511999999999@c.us", text: "Oi", linkPreview: false };

  test("POST /api/sendText: what it sends and what it answers", async () => {
    const out = await sendText(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "true_5511999999999@c.us_AAA" } as any);
    fits(out, sendTextContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/sendText");
    expect(req.body).toEqual({ session: "default", chatId: "5511999999999@c.us", text: "Oi", linkPreview: false });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendText(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendTextContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a session that waits for its phone: conflict; one that is not there: not_found", async () => {
    fake.script({ path: "/api/sendText", status: 422, body: { error: "Session status is not as expected.", session: "default", status: "SCAN_QR_CODE", expected: ["WORKING"] } });
    const e = await failure(sendText(input as any, ctx()), sendTextContract, conn);
    expect([e.code, e.message]).toEqual(["conflict", "the session is SCAN_QR_CODE, not WORKING"]);
    fake.script({ path: "/api/sendText", status: 422, body: { error: 'Session "x" does not exist', session: "x" } });
    expect((await failure(sendText(input as any, ctx()), sendTextContract, conn)).code).toBe("not_found");
  });

  test("the engines' other answers", async () => {
    fake.script({ path: "/api/sendText", status: 201, body: { key: { id: "K1" } } });
    expect((await sendText(input as any, ctx())).messageId).toBe("K1");
    fake.script({ path: "/api/sendText", status: 201, body: { id: { _serialized: "S1" } } });
    expect((await sendText(input as any, ctx())).messageId).toBe("S1");
  });
});

describe("waha/send-media@1", () => {
  const input = { chatId: "5511999999999@c.us", kind: "document", url: "https://example.com/nota.pdf", contentType: "application/pdf", fileName: "nota.pdf", caption: "Sua nota" };

  test("POST /api/sendFile: what it sends and what it answers", async () => {
    const out = await sendMedia(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "true_5511999999999@c.us_BBB" } as any);
    fits(out, sendMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/sendFile");
    expect(req.body).toEqual({ session: "default", chatId: "5511999999999@c.us", caption: "Sua nota", file: { mimetype: "application/pdf", filename: "nota.pdf", url: "https://example.com/nota.pdf" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMedia(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMediaContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("waha/check-number@1", () => {
  const input = { number: "5511999999999" };

  test("GET /api/contacts/check-exists: what it sends and what it answers", async () => {
    const out = await checkNumber(input as any, ctx());
    expect(out).toEqual({ exists: true, chatId: "5511999999999@c.us" } as any);
    fits(out, checkNumberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/contacts/check-exists");
    expect(Object.fromEntries(req.query)).toEqual({ phone: "5511999999999", session: "default" });
  });
});

describe("waha/start-session@1", () => {
  const input = { session: "loja" };

  test("POST /api/sessions: what it sends and what it answers", async () => {
    const out = await startSession(input as any, ctx());
    expect(out).toEqual({ session: "loja", state: "STARTING" } as any);
    fits(out, startSessionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/sessions");
    expect(req.body).toEqual({ name: "loja", start: true, config: {} });
  });

  test("a session that is there already: its webhook changes, and it starts", async () => {
    fake.script({ path: "/api/sessions", status: 422, body: { message: "Session 'default' already exists. Use PUT to update it.", error: "Unprocessable Entity", statusCode: 422 } });
    const c = ctx({ connections: { waha: { ...conn, webhookSecret: "k", serverUrl: fake.url } } });
    expect(await startSession({ webhookUrl: "https://app.example.com/waha" }, c)).toEqual({ session: "default", state: "STARTING" });
    expect(fake.requests.map((r) => `${r.method} ${r.path}`)).toEqual(["POST /api/sessions", "PUT /api/sessions/default", "POST /api/sessions/default/start"]);
  });

  test("the webhook goes with the key that signs it, and needs one", async () => {
    const webhookUrl = "https://app.example.com/waha";
    await startSession({ webhookUrl }, ctx({ connections: { waha: { ...conn, webhookSecret: "k", serverUrl: fake.url } } }));
    expect(fake.requests.at(-1)!.body.config.webhooks).toEqual([{ url: webhookUrl, events: ["message", "session.status"], hmac: { key: "k" } }]);
    const e: any = await startSession({ webhookUrl }, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
  });
});

describe("waha/get-session@1", () => {
  const input = {};

  test("GET /api/sessions/default: what it sends and what it answers", async () => {
    const out = await getSession(input as any, ctx());
    expect(out).toEqual({ session: "default", state: "WORKING", connected: true, chatId: "5511888888888@c.us", name: "Loja" } as any);
    fits(out, getSessionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/sessions/default");
  });
});

describe("waha/get-qr-code@1", () => {
  const input = {};

  test("GET /api/default/auth/qr: what it sends and what it answers", async () => {
    const out = await getQrCode(input as any, ctx());
    expect(out).toEqual({ qrText: "2@abc" } as any);
    fits(out, getQrCodeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/default/auth/qr");
    expect(Object.fromEntries(req.query)).toEqual({ format: "raw" });
  });
});

describe("waha/list-messages@1", () => {
  const input = { chatId: "5511999999999@c.us", limit: 5 };

  test("GET /api/default/chats/5511999999999%40c.us/messages: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { messageId: "false_5511999999999@c.us_AAA", fromMe: false, author: null, text: "Oi", hasFile: false, at: "2026-02-02T02:40:00.000Z" } ] } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/default/chats/5511999999999%40c.us/messages");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "5", downloadMedia: "false" });
  });
});

describe("waha/mark-seen@1", () => {
  const input = { chatId: "5511999999999@c.us" };

  test("POST /api/sendSeen: what it sends and what it answers", async () => {
    const out = await markSeen(input as any, ctx());
    expect(out).toEqual({ status: "seen" } as any);
    fits(out, markSeenContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/sendSeen");
    expect(req.body).toEqual({ session: "default", chatId: "5511999999999@c.us" });
  });
});

describe("waha/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { waha: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"23732e5fe06aa18b6af75a221115ec9ef25075ddc3c8c8671c140f9b2fd60917d08ac5910281ced0a54e79e00e3eda11f225949f19ac5d4710ac35a5648e8865","body":"{\"id\":\"evt_1\",\"timestamp\":1770000000000,\"event\":\"message\",\"session\":\"default\",\"me\":{\"id\":\"5511888888888@c.us\",\"pushName\":\"Loja\"},\"payload\":{\"id\":\"false_5511999999999@c.us_AAA\",\"timestamp\":1770000000,\"from\":\"5511999999999@c.us\",\"fromMe\":false,\"body\":\"Oi\",\"hasMedia\":false},\"engine\":\"NOWEB\"}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"eventId":"evt_1","type":"message","session":"default","chatId":"5511999999999@c.us","messageId":"false_5511999999999@c.us_AAA","fromMe":false,"text":"Oi","payload":{"id":"false_5511999999999@c.us_AAA","timestamp":1770000000,"from":"5511999999999@c.us","fromMe":false,"body":"Oi","hasMedia":false}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendText, { chatId: "5511999999999@c.us", text: "Oi", linkPreview: false }, sendTextContract, "/api/sendText"],
  [sendMedia, { chatId: "5511999999999@c.us", kind: "document", url: "https://example.com/nota.pdf", contentType: "application/pdf", fileName: "nota.pdf", caption: "Sua nota" }, sendMediaContract, "/api/sendFile"],
  [checkNumber, { number: "5511999999999" }, checkNumberContract, "/api/contacts/check-exists"],
  [startSession, { session: "loja" }, startSessionContract, "/api/sessions"],
  [getSession, {}, getSessionContract, "/api/sessions/default"],
  [getQrCode, {}, getQrCodeContract, "/api/default/auth/qr"],
  [listMessages, { chatId: "5511999999999@c.us", limit: 5 }, listMessagesContract, "/api/default/chats/5511999999999%40c.us/messages"],
  [markSeen, { chatId: "5511999999999@c.us" }, markSeenContract, "/api/sendSeen"],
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
    const e: any = await run(input, ctx({ connections: { waha: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
