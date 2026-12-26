// firebase/fcm-send@1 against the fake FCM HTTP v1 API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_PROJECT, FAKE_TOKEN, UNREGISTERED_TOKEN, startFakeFirebase } from "../fake/server";
import contract from "../nodes/v1/firebase/fcm-send/fcm-send.contract.json";
import execute from "../nodes/v1/firebase/fcm-send/fcm-send";
import { ctxFor, failure, fitsContract } from "./helpers";

const fake = startFakeFirebase();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);
const fail = (p: Promise<unknown>, secret?: string) => failure(p, contract.errors, secret);
const SEND = `/v1/projects/${FAKE_PROJECT}/messages:send`;
const notification = { title: "Order shipped", body: "It is on its way" };

test("sends to a device token once, with the bearer token, and answers FCM's message name", async () => {
  const out = await execute({ token: "device-1", notification, data: { orderId: "42" } }, ctx());
  expect(out).toEqual({ status: "sent", messageId: `projects/${FAKE_PROJECT}/messages/1000001`, sent: 1, failed: [] });
  fitsContract(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: SEND, body: { message: { token: "device-1", notification, data: { orderId: "42" } } } });
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
});

test("sends to a topic", async () => {
  expect(await execute({ topic: "news", notification }, ctx())).toMatchObject({ status: "sent" });
  expect(fake.requests[0]!.body).toEqual({ message: { topic: "news", notification } });
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute({ token: "device-1", notification }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", sent: 0, failed: [] });
  fitsContract(out, contract.output);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute({ topic: "news", notification }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
});

test("push/send@1's title, body and badge: the notification and the badge on both platforms", async () => {
  const out = await execute({ token: "device-1", title: "Hi", body: "There", badge: 3 }, ctx());
  expect(out).toMatchObject({ status: "sent", sent: 1, failed: [] });
  expect(fake.requests[0]!.body).toEqual({
    message: {
      token: "device-1",
      notification: { title: "Hi", body: "There" },
      apns: { payload: { aps: { badge: 3 } } },
      android: { notification: { notification_count: 3 } },
    },
  });
});

test("each platform's own options go as FCM names them, over the badge", async () => {
  await execute(
    {
      token: "device-1", title: "Hi", badge: 3,
      android: { priority: "HIGH", notification: { channel_id: "orders" } },
      apns: { headers: { "apns-priority": "5" }, payload: { aps: { badge: 9, sound: "ping" } } },
      webpush: { fcm_options: { link: "https://example.com" } },
      fcmOptions: { analytics_label: "orders" },
    },
    ctx(),
  );
  expect(fake.requests[0]!.body.message).toEqual({
    token: "device-1",
    notification: { title: "Hi" },
    android: { priority: "HIGH", notification: { channel_id: "orders", notification_count: 3 } },
    apns: { headers: { "apns-priority": "5" }, payload: { aps: { badge: 9, sound: "ping" } } },
    webpush: { fcm_options: { link: "https://example.com" } },
    fcm_options: { analytics_label: "orders" },
  });
});

test("notification wins over title and body, field by field", async () => {
  await execute({ topic: "news", title: "Hi", body: "There", notification: { title: "Order shipped" } }, ctx());
  expect(fake.requests[0]!.body.message.notification).toEqual({ title: "Order shipped", body: "There" });
});

test("tokens: one request each; a token FCM no longer knows goes in failed, the rest are sent", async () => {
  const out = await execute({ tokens: ["device-1", UNREGISTERED_TOKEN, "device-2"], title: "Hi", body: "There" }, ctx());
  expect(out).toEqual({ status: "sent", sent: 2, failed: [{ token: UNREGISTERED_TOKEN, reason: "UNREGISTERED", detail: "Requested entity was not found." }] });
  fitsContract(out, contract.output);
  expect(fake.requests.map((r) => r.body.message.token)).toEqual(["device-1", UNREGISTERED_TOKEN, "device-2"]);
});

test("an error carries FCM's own answer in its details", async () => {
  const e: any = await fail(execute({ token: UNREGISTERED_TOKEN, notification }, ctx()));
  expect(e.code).toBe("not_found");
  expect(e.details).toEqual({ status: 404, error: "NOT_FOUND", code: "UNREGISTERED", message: "Requested entity was not found." });
});

test("tokens: a failure that is not the token's stops the batch, saying how many went out", async () => {
  const wrong = { firebase: { projectId: FAKE_PROJECT, accessToken: "wrong-token-123", apiBase: fake.url } };
  const e = await fail(execute({ tokens: ["device-1", "device-2"], title: "Hi", body: "There" }, ctx({ connections: wrong })), "wrong-token-123");
  expect(e.code).toBe("unauthorized");
  expect(e.message).toContain("0 of 2 sent before");
  expect(fake.requests).toHaveLength(1);
});

test("the topic pattern takes FCM's topic characters and refuses /topics/ and spaces", () => {
  const re = new RegExp(contract.input.properties.topic.pattern);
  for (const ok of ["news", "user_42.alerts-~%20"]) expect(re.test(ok)).toBe(true);
  for (const bad of ["/topics/news", "two words", ""]) expect(re.test(bad)).toBe(false);
});

describe("errors", () => {
  test("no target, or two: invalid_input, nothing sent", async () => {
    for (const input of [{ notification }, { token: "device-1", topic: "news", notification }, { topic: "news", tokens: ["device-1"], notification }, { tokens: [], notification }]) {
      expect((await fail(execute(input, ctx()))).code).toBe("invalid_input");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("a token FCM no longer knows: not_found, saying UNREGISTERED", async () => {
    const e = await fail(execute({ token: UNREGISTERED_TOKEN, notification }, ctx()));
    expect(e.code).toBe("not_found");
    expect(e.message).toContain("UNREGISTERED");
  });

  test("a data value that is not a string: invalid_input, nothing sent", async () => {
    const e = await fail(execute({ topic: "news", data: { n: 1 as unknown as string } }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("data.n");
    expect(fake.requests).toHaveLength(0);
  });

  test("FCM's own 400 (INVALID_ARGUMENT): invalid_input, in FCM's words", async () => {
    fake.script({ path: SEND, status: 400, body: { error: { code: 400, status: "INVALID_ARGUMENT", message: "Invalid value at 'message.data[0].value' (TYPE_STRING), 1" } } });
    const e = await fail(execute({ topic: "news", notification }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("TYPE_STRING");
  });

  test("a sender the project does not own (403 SENDER_ID_MISMATCH): forbidden", async () => {
    fake.script({ path: SEND, status: 403, body: { error: { code: 403, status: "PERMISSION_DENIED", message: "SenderId mismatch", details: [{ errorCode: "SENDER_ID_MISMATCH" }] } } });
    const e = await fail(execute({ token: "device-1", notification }, ctx()));
    expect(e.code).toBe("forbidden");
    expect(e.message).toContain("SENDER_ID_MISMATCH");
  });

  test("another 4xx: provider_rejected", async () => {
    fake.script({ path: SEND, status: 413, body: { error: { code: 413, status: "INVALID_ARGUMENT", message: "Message is too big" } } });
    expect((await fail(execute({ topic: "news", notification }, ctx()))).code).toBe("provider_rejected");
  });

  test("a wrong token: unauthorized, and the message does not carry it", async () => {
    const wrong = { firebase: { projectId: FAKE_PROJECT, accessToken: "wrong-token-123", apiBase: fake.url } };
    const e = await fail(execute({ topic: "news", notification }, ctx({ connections: wrong })), "wrong-token-123");
    expect(e.code).toBe("unauthorized");
  });

  test("429 QUOTA_EXCEEDED: rate_limited, saying so", async () => {
    fake.script({
      path: SEND,
      status: 429,
      body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded.", details: [{ errorCode: "QUOTA_EXCEEDED" }] } },
    });
    const e = await fail(execute({ topic: "news", notification }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("QUOTA_EXCEEDED");
  });

  test("a 429 halfway a batch: the tokens left are in failed, rate_limited is only for nothing sent", async () => {
    const limit = { path: SEND, status: 429, body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded." } } };
    const real = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = ((...a: Parameters<typeof fetch>) => (++calls === 2 && fake.script(limit), real(...a))) as typeof fetch;
    try {
      const out = await execute({ tokens: ["device-1", "device-2", "device-3"], notification }, ctx());
      expect(out).toMatchObject({ status: "sent", sent: 1 });
      expect(out.failed).toEqual(["device-2", "device-3"].map((token) => ({ token, reason: "rate_limited" })));
      expect(calls).toBe(2);
    } finally {
      globalThis.fetch = real;
    }
  });

  test("a 503: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: SEND, status: 503, body: { error: { code: 503, status: "UNAVAILABLE", message: "The service is currently unavailable." } } });
    const e = await fail(execute({ topic: "news", notification }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: SEND, drop: true });
    expect((await fail(execute({ topic: "news", notification }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { firebase: { projectId: FAKE_PROJECT, accessToken: FAKE_TOKEN, apiBase: "http://127.0.0.1:1" } };
    expect((await fail(execute({ topic: "news", notification }, ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });
});
