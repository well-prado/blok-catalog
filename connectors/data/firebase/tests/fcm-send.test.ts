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
  expect(out).toEqual({ status: "sent", messageId: `projects/${FAKE_PROJECT}/messages/1000001` });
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
  expect(out).toEqual({ status: "maybe_sent" });
  fitsContract(out, contract.output);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute({ topic: "news", notification }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
});

test("the topic pattern takes FCM's topic characters and refuses /topics/ and spaces", () => {
  const re = new RegExp(contract.input.properties.topic.pattern);
  for (const ok of ["news", "user_42.alerts-~%20"]) expect(re.test(ok)).toBe(true);
  for (const bad of ["/topics/news", "two words", ""]) expect(re.test(bad)).toBe(false);
});

describe("errors", () => {
  test("neither token nor topic, or both: firebase_refused, nothing sent", async () => {
    for (const input of [{ notification }, { token: "device-1", topic: "news", notification }]) {
      expect((await fail(execute(input, ctx()))).code).toBe("firebase_refused");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("a token FCM no longer knows: firebase_not_found, saying UNREGISTERED", async () => {
    const e = await fail(execute({ token: UNREGISTERED_TOKEN, notification }, ctx()));
    expect(e.code).toBe("firebase_not_found");
    expect(e.message).toContain("UNREGISTERED");
  });

  test("a data value that is not a string: firebase_refused, in FCM's words", async () => {
    const e = await fail(execute({ topic: "news", data: { n: 1 as unknown as string } }, ctx()));
    expect(e.code).toBe("firebase_refused");
    expect(e.message).toContain("TYPE_STRING");
  });

  test("a wrong token: firebase_refused, and the message does not carry it", async () => {
    const wrong = { firebase: { projectId: FAKE_PROJECT, accessToken: "wrong-token-123", apiBase: fake.url } };
    const e = await fail(execute({ topic: "news", notification }, ctx({ connections: wrong })), "wrong-token-123");
    expect(e.code).toBe("firebase_refused");
  });

  test("429 QUOTA_EXCEEDED: firebase_rate_limited, saying so", async () => {
    fake.script({
      path: SEND,
      status: 429,
      body: { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded.", details: [{ errorCode: "QUOTA_EXCEEDED" }] } },
    });
    const e = await fail(execute({ topic: "news", notification }, ctx()));
    expect(e.code).toBe("firebase_rate_limited");
    expect(e.message).toContain("QUOTA_EXCEEDED");
  });

  test("a 503: firebase_unreachable, the message may have been sent", async () => {
    fake.script({ path: SEND, status: 503, body: { error: { code: 503, status: "UNAVAILABLE", message: "The service is currently unavailable." } } });
    const e = await fail(execute({ topic: "news", notification }, ctx()));
    expect(e.code).toBe("firebase_unreachable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: firebase_unreachable", async () => {
    fake.script({ path: SEND, drop: true });
    expect((await fail(execute({ topic: "news", notification }, ctx()))).code).toBe("firebase_unreachable");
  });

  test("nothing listening: firebase_unreachable", async () => {
    const down = { firebase: { projectId: FAKE_PROJECT, accessToken: FAKE_TOKEN, apiBase: "http://127.0.0.1:1" } };
    expect((await fail(execute({ topic: "news", notification }, ctx({ connections: down })))).code).toBe("firebase_unreachable");
  });
});
