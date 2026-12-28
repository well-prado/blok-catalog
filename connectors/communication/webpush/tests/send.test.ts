// webpush/send@1 against the fake push service: one test per behaviour the contract promises. The test holds each
// subscription's private key, as the browser does, and decrypts what reached the fake with its own RFC 8291 reader
// (HKDF from node:crypto, written apart from the handler's HMAC steps).
import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify, type ECDH } from "node:crypto";
import { GONE, MISSING, startFakePush, vapidKeys } from "../fake/server";
import contract from "../nodes/v1/webpush/send/send.contract.json";
import execute from "../nodes/v1/webpush/send/send";

const vapid = vapidKeys();
const fake = startFakePush(vapid.publicKey);
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const SUBJECT = "mailto:ops@example.com";
const conn = (over: Record<string, unknown> = {}) => ({
  webpush: { vapidPublicKey: vapid.publicKey, vapidPrivateKey: vapid.privateKey, subject: SUBJECT, insecureEndpoints: "true", ...over },
});
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:push", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const msg = { title: "Order shipped", body: "It is on its way" };

// A browser's subscription: its key pair and auth secret stay here; the token is what the app stored.
function browser(path: string, endpoint = `${fake.url}${path}`) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const token = JSON.stringify({ endpoint, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } });
  return { ecdh, auth, token };
}

// RFC 8291 section 3.4 / RFC 8188, the receiving side.
function decrypt(body: Buffer, ua: ECDH, authSecret: Buffer): string {
  const salt = body.subarray(0, 16);
  const rs = body.readUInt32BE(16);
  const idlen = body[20]!;
  const asPublic = body.subarray(21, 21 + idlen);
  const sealed = body.subarray(21 + idlen);
  expect(rs).toBe(4096);
  expect(idlen).toBe(65);
  const uaPublic = ua.getPublicKey();
  const shared = ua.computeSecret(asPublic);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  expect(plain.at(-1)).toBe(2); // the last record's delimiter, no padding
  return plain.subarray(0, -1).toString("utf8");
}

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(vapid.privateKey);
  expect(String(e.message)).not.toMatch(/vapid t=/);
  return e as Error & { code: string };
}

function fitsContract(out: any) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
  for (const f of out.failed) expect(Object.keys(f).sort()).toEqual(["reason", "token"]);
}

test("encrypts the payload for each subscription, so only that browser can read it", async () => {
  const a = browser("/push/a");
  const b = browser("/push/b");
  const out = await execute({ tokens: [a.token, b.token], ...msg, data: { orderId: "42" }, badge: 1 }, ctx());
  expect(out).toEqual({ status: "sent", sent: 2, failed: [] });
  fitsContract(out);
  const ra = fake.requests.find((r) => r.path === "/push/a")!;
  const rb = fake.requests.find((r) => r.path === "/push/b")!;
  expect(JSON.parse(decrypt(ra.body, a.ecdh, a.auth))).toEqual({ ...msg, data: { orderId: "42" }, badge: 1 });
  expect(JSON.parse(decrypt(rb.body, b.ecdh, b.auth))).toEqual({ ...msg, data: { orderId: "42" }, badge: 1 });
  expect(() => decrypt(ra.body, b.ecdh, b.auth)).toThrow(); // b's keys do not open a's message
  expect(ra.body.subarray(0, 16).equals(rb.body.subarray(0, 16))).toBe(false); // a fresh salt per message
});

test("sends the Web Push headers and a VAPID JWT for the endpoint's origin, signed by the VAPID key", async () => {
  await execute({ tokens: [browser("/push/a").token], ...msg }, ctx());
  const r = fake.requests[0]!;
  expect(r.method).toBe("POST");
  expect(r.headers.get("content-encoding")).toBe("aes128gcm");
  expect(r.headers.get("content-type")).toBe("application/octet-stream");
  expect(Number(r.headers.get("ttl"))).toBeGreaterThan(0);
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(r.headers.get("authorization")!)!;
  expect(k).toBe(vapid.publicKey);
  const [h, c, s] = t!.split(".");
  const claims = JSON.parse(Buffer.from(c!, "base64url").toString());
  expect(claims).toMatchObject({ aud: fake.url, sub: SUBJECT });
  expect(claims.exp - Date.now() / 1000).toBeLessThanOrEqual(24 * 3600);
  const point = Buffer.from(vapid.publicKey, "base64url");
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") }, format: "jwk" });
  expect(verify("sha256", Buffer.from(`${h}.${c}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(s!, "base64url"))).toBe(true);
});

test("the Topic comes from the step key: the same step sends the same topic, none outside a run", async () => {
  const { token } = browser("/push/a");
  await execute({ tokens: [token], ...msg }, ctx());
  await execute({ tokens: [token], ...msg }, ctx());
  await execute({ tokens: [token], ...msg }, ctx({ stepKey: "run_2:push" }));
  await execute({ tokens: [token], ...msg }, ctx({ stepKey: null, stepStarts: null }));
  const topics = fake.requests.map((r) => r.headers.get("topic"));
  expect(topics[0]).toMatch(/^[A-Za-z0-9_-]{32}$/);
  expect(topics[1]).toBe(topics[0]);
  expect(topics[2]).not.toBe(topics[0]);
  expect(topics[3]).toBeNull();
});

test("ttlSeconds, urgency and topic go to the push service; without them it is four weeks, normal, the step", async () => {
  const { token } = browser("/push/a");
  await execute({ tokens: [token], ...msg }, ctx());
  await execute({ tokens: [token], ...msg, ttlSeconds: 0, urgency: "high", topic: "order:42" }, ctx());
  await execute({ tokens: [token], ...msg, topic: "order:42" }, ctx({ stepKey: "run_2:push" }));
  const [plain, asked, later] = fake.requests.map((r) => ({ ttl: r.headers.get("ttl"), urgency: r.headers.get("urgency"), topic: r.headers.get("topic") }));
  expect(plain).toMatchObject({ ttl: "2419200", urgency: "normal" });
  expect(asked).toMatchObject({ ttl: "0", urgency: "high" });
  expect(asked!.topic).toMatch(/^[A-Za-z0-9_-]{32}$/);
  expect(later!.topic).toBe(asked!.topic);
  expect(plain!.topic).not.toBe(asked!.topic);
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute({ tokens: [browser("/push/a").token], ...msg }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", sent: 0, failed: [] });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("per-token failures: 404 and 410 are expired, an unusable subscription is invalid_token; the rest are sent", async () => {
  const ok = browser("/push/a").token;
  const gone = browser(GONE).token;
  const missing = browser(MISSING).token;
  const badKeys = JSON.stringify({ endpoint: `${fake.url}/push/x`, keys: { p256dh: "AAAA", auth: "BBBB" } });
  const offCurve = JSON.stringify({ endpoint: `${fake.url}/push/x`, keys: { p256dh: Buffer.alloc(65, 4).toString("base64url"), auth: randomBytes(16).toString("base64url") } });
  const out = await execute({ tokens: [ok, gone, missing, "not json", badKeys, offCurve], ...msg }, ctx());
  expect(out).toEqual({
    status: "sent",
    sent: 1,
    failed: [
      { token: gone, reason: "expired" },
      { token: missing, reason: "expired" },
      { token: "not json", reason: "invalid_token" },
      { token: badKeys, reason: "invalid_token" },
      { token: offCurve, reason: "invalid_token" },
    ],
  });
  fitsContract(out);
  expect(fake.requests).toHaveLength(3);
});

test("an endpoint that is not https on a host name is refused unless insecureEndpoints: never requested", async () => {
  const strict = ctx({ connections: conn({ insecureEndpoints: undefined }) });
  const tokens = [
    browser("/push/a").token, // http://127.0.0.1
    browser("", "https://127.0.0.1/push/a").token,
    browser("", "https://[::1]/push/a").token,
    browser("", "https://localhost/push/a").token,
    browser("", "https://metadata/push/a").token,
    browser("", "file:///etc/passwd").token,
  ];
  const out = await execute({ tokens, ...msg }, strict);
  expect(out.sent).toBe(0);
  expect(out.failed.map((f) => f.reason)).toEqual(tokens.map(() => "invalid_token"));
  expect(fake.requests).toHaveLength(0);
});

test("a redirect is not followed: it is that token's failure", async () => {
  fake.script({ status: 307 });
  const { token } = browser("/push/a");
  const e = await failure(execute({ tokens: [token], ...msg }, ctx()));
  expect(e.code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(1);
});

test("a 5xx after another subscription went out is that token's failure, not an error", async () => {
  fake.script({ status: 201 }, { status: 503 });
  const out = await execute({ tokens: [browser("/push/a").token, browser("/push/b").token], ...msg }, ctx());
  expect(out.sent).toBe(1);
  expect(out.failed.map((f) => f.reason)).toEqual(["upstream_unavailable"]);
});

describe("errors", () => {
  test("a connection without its fields, or a bad subject: unauthorized, nothing sent", async () => {
    for (const over of [{ vapidPublicKey: undefined }, { vapidPrivateKey: undefined }, { subject: undefined }, { subject: "ops@example.com" }]) {
      expect((await failure(execute({ tokens: [browser("/push/a").token], ...msg }, ctx({ connections: conn(over) })))).code).toBe("unauthorized");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("VAPID keys that are not a P-256 pair, or do not match: unauthorized", async () => {
    const other = vapidKeys();
    for (const over of [{ vapidPrivateKey: "short" }, { vapidPublicKey: "AAAA" }, { vapidPrivateKey: other.privateKey }]) {
      expect((await failure(execute({ tokens: [browser("/push/a").token], ...msg }, ctx({ connections: conn(over) })))).code).toBe("unauthorized");
    }
  });

  test("a subscription made with another VAPID key: the service's 403 is forbidden", async () => {
    const other = vapidKeys();
    const e = await failure(
      execute({ tokens: [browser("/push/a").token], ...msg }, ctx({ connections: conn({ vapidPublicKey: other.publicKey, vapidPrivateKey: other.privateKey }) })),
    );
    expect(e.code).toBe("forbidden");
  });

  test("401 from the service: unauthorized", async () => {
    fake.script({ status: 401 });
    expect((await failure(execute({ tokens: [browser("/push/a").token], ...msg }, ctx()))).code).toBe("unauthorized");
  });

  test("a payload over what one record holds, or no tokens: invalid_input, nothing sent", async () => {
    const big = { tokens: [browser("/push/a").token], ...msg, data: { big: "x".repeat(4000) } };
    expect((await failure(execute(big, ctx()))).code).toBe("invalid_input");
    expect((await failure(execute({ tokens: [], ...msg }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("the largest payload that fits is 4096 bytes on the wire and is taken", async () => {
    const base = JSON.stringify({ ...msg, data: { big: "" } }).length;
    const out = await execute({ tokens: [browser("/push/a").token], ...msg, data: { big: "x".repeat(3993 - base) } }, ctx());
    expect(out.sent).toBe(1);
    expect(fake.requests[0]!.body.length).toBe(4096);
  });

  test("429: rate_limited, retryable", async () => {
    fake.script({ status: 429 });
    expect((await failure(execute({ tokens: [browser("/push/a").token], ...msg }, ctx()))).code).toBe("rate_limited");
    expect(contract.retryable).toContain("rate_limited");
  });

  test("a limit beside a lost answer is not rate_limited: one may have been sent (nothingDone)", async () => {
    fake.script({ status: 429 }, { status: 500 });
    const e = await failure(execute({ tokens: [browser("/push/a").token, browser("/push/b").token], ...msg }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("5xx: upstream_unavailable, retryable, saying it may have been sent", async () => {
    fake.script({ status: 500 });
    const e = await failure(execute({ tokens: [browser("/push/a").token], ...msg }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
    expect(contract.retryable).toContain("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ drop: true });
    expect((await failure(execute({ tokens: [browser("/push/a").token], ...msg }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const e = await failure(execute({ tokens: [browser("", "http://127.0.0.1:1/push/a").token], ...msg }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout, not retryable (no idempotency key)", async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const spy = spyOn(AbortSignal, "timeout").mockImplementation(() => real(1));
    const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>((r) => setTimeout(() => r(new Response(null, { status: 201 })), 300)) });
    try {
      const e = await failure(execute({ tokens: [browser("", `http://127.0.0.1:${slow.port}/push/a`).token], ...msg }, ctx()));
      expect(e.code).toBe("timeout");
    } finally {
      spy.mockRestore();
      slow.stop(true);
    }
    expect(contract.retryable).not.toContain("timeout");
  });
});
