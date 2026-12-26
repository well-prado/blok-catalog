// apns/send@1 against the fake APNs (HTTP/2): one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, setSystemTime, spyOn, test } from "bun:test";
import { verify } from "node:crypto";
import { BAD_TOKEN, FAKE_BUNDLE, FAKE_KEY_ID, FAKE_TEAM, UNREGISTERED_TOKEN, fakeKeyPair, startFakeApns } from "../fake/server";
import contract from "../nodes/v1/apns/send/send.contract.json";
import execute from "../nodes/v1/apns/send/send";

const keys = fakeKeyPair();
const fake = await startFakeApns(keys.publicKey);
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  setSystemTime();
});

const T1 = "a1".repeat(32);
const T2 = "b2".repeat(32);
const conn = (over: Record<string, unknown> = {}) => ({
  apns: { teamId: FAKE_TEAM, keyId: FAKE_KEY_ID, privateKey: keys.pem, bundleId: FAKE_BUNDLE, environment: "sandbox", apiBase: fake.url, ...over },
});
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:push", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const msg = { title: "Order shipped", body: "It is on its way" };
const KEY_BODY = keys.pem.replace(/-----[^-]+-----|\s/g, "");

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(KEY_BODY.slice(20, 60));
  expect(String(e.message)).not.toMatch(/bearer|eyJ/);
  return e as Error & { code: string };
}

function fitsContract(out: any) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
  for (const f of out.failed) expect(Object.keys(f).sort()).toEqual(["detail", "reason", "token"]);
}

test("sends one request per token with the provider token, topic and payload, and counts them", async () => {
  const out = await execute({ tokens: [T1, T2], ...msg, data: { orderId: "42" }, badge: 3 }, ctx());
  expect(out).toEqual({ status: "sent", sent: 2, failed: [] });
  fitsContract(out);
  expect(fake.requests.map((r) => r.path).sort()).toEqual([`/3/device/${T1}`, `/3/device/${T2}`]);
  const r = fake.requests[0]!;
  expect(r.method).toBe("POST");
  expect(r.body).toEqual({ orderId: "42", aps: { alert: msg, badge: 3, sound: "default" } });
  expect(r.headers).toMatchObject({ "apns-topic": FAKE_BUNDLE, "apns-push-type": "alert", "apns-priority": "10" });
  const [h, c, s] = r.headers.authorization!.replace(/^bearer /, "").split(".");
  expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual({ alg: "ES256", kid: FAKE_KEY_ID });
  expect(JSON.parse(Buffer.from(c!, "base64url").toString())).toMatchObject({ iss: FAKE_TEAM });
  expect(verify("sha256", Buffer.from(`${h}.${c}`), { key: keys.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s!, "base64url"))).toBe(true);
});

test("apns-id and apns-collapse-id come from the step key: the same step sends the same ids", async () => {
  await execute({ tokens: [T1, T2], ...msg }, ctx());
  const first = fake.requests.map((r) => [r.path, r.headers["apns-id"], r.headers["apns-collapse-id"]]).sort();
  fake.reset();
  await execute({ tokens: [T1, T2], ...msg }, ctx());
  const again = fake.requests.map((r) => [r.path, r.headers["apns-id"], r.headers["apns-collapse-id"]]).sort();
  expect(again).toEqual(first);
  expect(first[0]![1]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(first[0]![1]).not.toBe(first[1]![1]); // one apns-id per notification
  expect(first[0]![2]).toBe(first[1]![2]);
  expect(first[0]![2]!.length).toBeLessThanOrEqual(64);
  fake.reset();
  await execute({ tokens: [T1], ...msg }, ctx({ stepKey: "run_2:push" }));
  expect(fake.requests[0]!.headers["apns-collapse-id"]).not.toBe(first[0]![2]);
});

test("what Apple takes beyond an alert: aps, a payload of any shape and the apns headers", async () => {
  const out = await execute(
    {
      tokens: [T1], ...msg, badge: 1, data: { orderId: "42" }, payload: { order: { id: 42, lines: [1, 2] } },
      aps: { alert: { subtitle: "Today" }, sound: "ping.caf", "thread-id": "orders", "mutable-content": 1 },
      topic: `${FAKE_BUNDLE}`, priority: 5, expiration: 1_900_000_000, collapseId: "order-42",
    },
    ctx(),
  );
  expect(out).toMatchObject({ sent: 1 });
  const r = fake.requests[0]!;
  expect(r.body).toEqual({
    orderId: "42",
    order: { id: 42, lines: [1, 2] },
    aps: { alert: { ...msg, subtitle: "Today" }, badge: 1, sound: "ping.caf", "thread-id": "orders", "mutable-content": 1 },
  });
  expect(r.headers).toMatchObject({
    "apns-push-type": "alert", "apns-priority": "5", "apns-expiration": "1900000000", "apns-collapse-id": "order-42", "apns-topic": FAKE_BUNDLE,
  });
});

test("a background push has no alert and no sound, and goes at priority 5", async () => {
  await execute({ tokens: [T1], aps: { "content-available": 1 }, payload: { sync: true } }, ctx());
  expect(fake.requests[0]!.body).toEqual({ sync: true, aps: { "content-available": 1 } });
  expect(fake.requests[0]!.headers).toMatchObject({ "apns-push-type": "background", "apns-priority": "5" });
});

test("aps.sound null sends an alert with no sound", async () => {
  await execute({ tokens: [T1], ...msg, aps: { sound: null } }, ctx());
  expect(fake.requests[0]!.body).toEqual({ aps: { alert: msg } });
});

test("a badge alone is an alert push with no words", async () => {
  await execute({ tokens: [T1], badge: 0 }, ctx());
  expect(fake.requests[0]!.body).toEqual({ aps: { badge: 0 } });
  expect(fake.requests[0]!.headers["apns-push-type"]).toBe("alert");
});

test("the provider token is reused within 50 minutes and signed anew after", async () => {
  setSystemTime(new Date("2030-01-01T00:00:00Z"));
  await execute({ tokens: [T1], ...msg }, ctx());
  setSystemTime(new Date("2030-01-01T00:49:00Z"));
  await execute({ tokens: [T1], ...msg }, ctx());
  setSystemTime(new Date("2030-01-01T00:51:00Z"));
  await execute({ tokens: [T1], ...msg }, ctx());
  const [a, b, c] = fake.requests.map((r) => r.headers.authorization);
  expect(b).toBe(a);
  expect(c).not.toBe(a);
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute({ tokens: [T1], ...msg }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", sent: 0, failed: [] });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts and stepKey null) it sends, with no collapse id", async () => {
  expect(await execute({ tokens: [T1], ...msg }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent", sent: 1 });
  expect(fake.requests[0]!.headers["apns-collapse-id"]).toBeUndefined();
  expect(fake.requests[0]!.headers["apns-id"]).toMatch(/^[0-9a-f-]{36}$/);
});

test("per-token failures: 410 is expired, BadDeviceToken and a non-hex token are invalid_token; the rest are sent", async () => {
  const out = await execute({ tokens: [T1, UNREGISTERED_TOKEN, BAD_TOKEN, "not/a token"], ...msg }, ctx());
  expect(out).toEqual({
    status: "sent",
    sent: 1,
    failed: [
      { token: UNREGISTERED_TOKEN, reason: "expired", detail: "Unregistered" },
      { token: BAD_TOKEN, reason: "invalid_token", detail: "BadDeviceToken" },
      { token: "not/a token", reason: "invalid_token", detail: "not a hex device token" },
    ],
  });
  fitsContract(out);
  expect(fake.requests).toHaveLength(3); // the non-hex token never left
});

test("only token failures (none sent) still answer, so the app can forget them", async () => {
  expect(await execute({ tokens: [UNREGISTERED_TOKEN], ...msg }, ctx())).toEqual({
    status: "sent",
    sent: 0,
    failed: [{ token: UNREGISTERED_TOKEN, reason: "expired", detail: "Unregistered" }],
  });
});

test("a 5xx after another token went out is that token's failure, not an error", async () => {
  fake.script({ status: 200 }, { status: 503, reason: "ServiceUnavailable" });
  const out = await execute({ tokens: [T1, T2], ...msg }, ctx());
  expect(out.sent).toBe(1);
  expect(out.failed).toHaveLength(1);
  expect(out.failed[0]!.reason).toBe("upstream_unavailable");
});

test("the production environment is the default; sandbox picks Apple's sandbox host", async () => {
  // Only checked by what is refused: an unknown environment never connects.
  expect((await failure(execute({ tokens: [T1], ...msg }, ctx({ connections: conn({ environment: "staging" }) })))).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a connection without its fields: unauthorized, nothing sent", async () => {
    for (const missing of ["teamId", "keyId", "privateKey", "bundleId"]) {
      const e = await failure(execute({ tokens: [T1], ...msg }, ctx({ connections: conn({ [missing]: undefined }) })));
      expect(e.code).toBe("unauthorized");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("a privateKey that is not a P-256 PKCS#8 key: unauthorized", async () => {
    for (const privateKey of ["not a key", Buffer.from("nope").toString("base64")]) {
      expect((await failure(execute({ tokens: [T1], ...msg }, ctx({ connections: conn({ privateKey }) })))).code).toBe("unauthorized");
    }
  });

  test("the key without its PEM lines (base64 PKCS#8) is read the same", async () => {
    expect(await execute({ tokens: [T1], ...msg }, ctx({ connections: conn({ privateKey: KEY_BODY }) }))).toMatchObject({ sent: 1 });
  });

  test("a wrong key or team: 403 InvalidProviderToken is unauthorized, and the cached token is dropped", async () => {
    const other = fakeKeyPair();
    const e = await failure(execute({ tokens: [T1], ...msg }, ctx({ connections: conn({ privateKey: other.pem }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("InvalidProviderToken");
    setSystemTime(new Date(Date.now() + 2000));
    fake.reset();
    await execute({ tokens: [T1], ...msg }, ctx({ connections: conn({ privateKey: other.pem }) })).catch(() => {});
    await execute({ tokens: [T1], ...msg }, ctx({ connections: conn({ privateKey: other.pem }) })).catch(() => {});
    const [a, b] = fake.requests.map((r) => r.headers.authorization);
    expect(a).not.toBe(b); // signed again each time instead of resending a token APNs refused
  });

  test("another 403 (TopicDisallowed): forbidden", async () => {
    fake.script({ status: 403, reason: "TopicDisallowed" });
    expect((await failure(execute({ tokens: [T1], ...msg }, ctx()))).code).toBe("forbidden");
    fake.script({ status: 403, reason: "TopicDisallowed" });
    const e: any = await failure(execute({ tokens: [T1], ...msg }, ctx()));
    expect(e.details).toEqual({ status: 403, reason: "TopicDisallowed" });
  });

  test("a wrong bundle id: invalid_token for that device (DeviceTokenNotForTopic)", async () => {
    const out = await execute({ tokens: [T1], ...msg }, ctx({ connections: conn({ bundleId: "com.other.app" }) }));
    expect(out.failed).toEqual([{ token: T1, reason: "invalid_token", detail: "DeviceTokenNotForTopic" }]);
  });

  test("429 TooManyRequests: rate_limited", async () => {
    fake.script({ status: 429, reason: "TooManyRequests" });
    const e = await failure(execute({ tokens: [T1], ...msg }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(contract.retryable).toContain("rate_limited");
  });

  test("a limit beside a lost answer is not rate_limited: one may have been sent (nothingDone)", async () => {
    fake.script({ status: 429, reason: "TooManyRequests" }, { status: 500, reason: "InternalServerError" });
    const e = await failure(execute({ tokens: [T1, T2], ...msg }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("500 and 503: upstream_unavailable, retryable", async () => {
    for (const [status, reason] of [[500, "InternalServerError"], [503, "ServiceUnavailable"]] as const) {
      fake.script({ status, reason });
      const e = await failure(execute({ tokens: [T1], ...msg }, ctx()));
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain(reason);
    }
    expect(contract.retryable).toContain("upstream_unavailable");
  });

  test("a dropped stream: upstream_unavailable, saying it may have been sent", async () => {
    fake.script({ drop: true });
    const e = await failure(execute({ tokens: [T1], ...msg }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const e = await failure(execute({ tokens: [T1, T2], ...msg }, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })));
    expect(e.code).toBe("upstream_unavailable");
  });

  test("no answer in 10 s: timeout, not retryable (APNs takes no idempotency key)", async () => {
    const realSetTimeout = globalThis.setTimeout;
    const spy = spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) =>
      realSetTimeout(fn, ms === 10_000 ? 50 : ms)) as any);
    fake.script({ hang: true });
    try {
      expect((await failure(execute({ tokens: [T1], ...msg }, ctx()))).code).toBe("timeout");
    } finally {
      spy.mockRestore();
    }
    expect(contract.retryable).not.toContain("timeout");
  });

  test("data holding aps, a payload over 4 KB, or no tokens: invalid_input, nothing sent", async () => {
    const inputs: any[] = [
      { tokens: [T1], ...msg, data: { aps: "x" } },
      { tokens: [T1], ...msg, data: { big: "x".repeat(5000) } },
      { tokens: [], ...msg },
      { tokens: [T1], ...msg, payload: { aps: {} } },
      { tokens: [T1] }, // nothing to show
    ];
    for (const input of inputs) expect((await failure(execute(input, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});
