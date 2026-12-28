// expo/send@1 against the fake Expo push API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { FAKE_ACCESS_TOKEN, PATH, TOO_BIG, UNREGISTERED, startFakeExpo } from "../fake/server";
import contract from "../nodes/v1/expo/send/send.contract.json";
import execute from "../nodes/v1/expo/send/send";

const fake = startFakeExpo();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ expo: { accessToken: FAKE_ACCESS_TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:push", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const msg = { title: "Order shipped", body: "It is on its way" };
const tok = (n: number) => `ExponentPushToken[device-${n}]`;

async function failure(p: Promise<unknown>, secret = FAKE_ACCESS_TOKEN) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}

function fitsContract(out: any) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
  for (const f of out.failed) expect(Object.keys(f).sort()).toEqual(["reason", "token"]);
  for (const t of out.tickets ?? []) expect(Object.keys(t).sort()).toEqual(["id", "token"]);
}

test("sends one request with a message per token and the bearer token, and answers the ticket ids", async () => {
  const out = await execute({ tokens: [tok(1), "ExpoPushToken[device-2]"], ...msg, data: { orderId: "42" }, badge: 2 }, ctx());
  expect(out).toEqual({
    status: "sent",
    sent: 2,
    failed: [],
    tickets: [
      { token: tok(1), id: expect.stringMatching(/^0000000-ticket-\d+$/) },
      { token: "ExpoPushToken[device-2]", id: expect.stringMatching(/^0000000-ticket-\d+$/) },
    ],
  });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: PATH });
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_ACCESS_TOKEN}`);
  expect(r.body).toEqual([
    { to: tok(1), ...msg, data: { orderId: "42" }, badge: 2, sound: "default" },
    { to: "ExpoPushToken[device-2]", ...msg, data: { orderId: "42" }, badge: 2, sound: "default" },
  ]);
});

test("without an access token it sends no authorization header", async () => {
  await execute({ tokens: [tok(1)], ...msg }, ctx({ connections: conn({ accessToken: undefined }) }));
  expect(fake.requests[0]!.headers.get("authorization")).toBeNull();
});

test("says how long it is worth, how much it insists, what it replaces and its Android channel", async () => {
  await execute({ tokens: [tok(1)], ...msg, ttlSeconds: 20, urgency: "high", topic: "offer", channelId: "offers" }, ctx());
  expect(fake.requests[0]!.body).toEqual([{ to: tok(1), ...msg, sound: "default", ttl: 20, priority: "high", collapseId: "offer", tag: "offer", channelId: "offers" }]);
  await execute({ tokens: [tok(1)], ...msg, ttlSeconds: 0, topic: "é".repeat(40) }, ctx());
  const [long] = fake.requests[1]!.body;
  expect(long.ttl).toBe(0);
  expect(long.collapseId).toMatch(/^[0-9a-f]{64}$/);
  expect(long.tag).toBe(long.collapseId);
});

test("the connection is optional", () => {
  expect(contract.connections.expo.optional).toBe(true);
});

test("250 tokens go in batches of 100, 100 and 50", async () => {
  const tokens = Array.from({ length: 250 }, (_, i) => tok(i));
  const out = await execute({ tokens, ...msg }, ctx());
  expect(out.sent).toBe(250);
  expect(fake.requests.map((r) => r.body.length)).toEqual([100, 100, 50]);
  expect(out.tickets!.map((t) => t.token)).toEqual(tokens);
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute({ tokens: [tok(1)], ...msg }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", sent: 0, failed: [] });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute({ tokens: [tok(1)], ...msg }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ sent: 1 });
});

test("ticket errors: DeviceNotRegistered is expired, others keep Expo's name, a bad token is invalid_token and never sent", async () => {
  const out = await execute({ tokens: [tok(1), UNREGISTERED, "not-a-token", TOO_BIG], ...msg }, ctx());
  expect(out).toEqual({
    status: "sent",
    sent: 1,
    failed: [
      { token: UNREGISTERED, reason: "expired" },
      { token: "not-a-token", reason: "invalid_token" },
      { token: TOO_BIG, reason: "MessageTooBig" },
    ],
    tickets: [{ token: tok(1), id: expect.stringMatching(/^0000000-ticket-/) }],
  });
  fitsContract(out);
  expect(fake.requests[0]!.body.map((m: any) => m.to)).toEqual([tok(1), UNREGISTERED, TOO_BIG]);
});

test("only token failures (none sent) still answer, with no tickets", async () => {
  expect(await execute({ tokens: [UNREGISTERED], ...msg }, ctx())).toEqual({ status: "sent", sent: 0, failed: [{ token: UNREGISTERED, reason: "expired" }] });
});

test("a batch refused after another went out fails its tokens, not the step", async () => {
  fake.script({ path: PATH, status: 200, body: { data: Array.from({ length: 100 }, (_, i) => ({ status: "ok", id: `t${i}` })) } });
  fake.script({ path: PATH, status: 503, body: { errors: [{ code: "INTERNAL_SERVER_ERROR", message: "down" }] } });
  const out = await execute({ tokens: Array.from({ length: 101 }, (_, i) => tok(i)), ...msg }, ctx());
  expect(out.sent).toBe(100);
  expect(out.failed).toEqual([{ token: tok(100), reason: "upstream_unavailable" }]);
});

describe("errors", () => {
  test("no tokens: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ tokens: [], ...msg }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("400 VALIDATION_ERROR, or a 200 with errors and no data: invalid_input, in Expo's words", async () => {
    fake.script({ path: PATH, status: 400, body: { errors: [{ code: "VALIDATION_ERROR", message: '"title" is too long' }] } });
    const e = await failure(execute({ tokens: [tok(1)], ...msg }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("VALIDATION_ERROR");
    fake.script({ path: PATH, status: 200, body: { errors: [{ code: "PUSH_TOO_MANY_EXPERIENCE_IDS", message: "two projects" }] } });
    expect((await failure(execute({ tokens: [tok(1)], ...msg }, ctx()))).code).toBe("invalid_input");
  });

  test("a wrong access token: unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ tokens: [tok(1)], ...msg }, ctx({ connections: conn({ accessToken: "wrong-access-123" }) })), "wrong-access-123");
    expect(e.code).toBe("unauthorized");
  });

  test("403: forbidden", async () => {
    fake.script({ path: PATH, status: 403, body: { errors: [{ code: "FORBIDDEN", message: "no" }] } });
    expect((await failure(execute({ tokens: [tok(1)], ...msg }, ctx()))).code).toBe("forbidden");
  });

  test("429 TOO_MANY_REQUESTS: rate_limited, retryable", async () => {
    fake.script({ path: PATH, status: 429, body: { errors: [{ code: "TOO_MANY_REQUESTS", message: "slow down" }] } });
    expect((await failure(execute({ tokens: [tok(1)], ...msg }, ctx()))).code).toBe("rate_limited");
    expect(contract.retryable).toContain("rate_limited");
  });

  test("a limit beside a lost answer is not rate_limited: one may have been sent (nothingDone)", async () => {
    fake.script({ path: PATH, status: 429 }, { path: PATH, status: 502 });
    const e = await failure(execute({ tokens: Array.from({ length: 101 }, (_, i) => tok(i)), ...msg }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("5xx: upstream_unavailable, retryable, saying it may have been sent", async () => {
    fake.script({ path: PATH, status: 502 });
    const e = await failure(execute({ tokens: [tok(1)], ...msg }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
    expect(contract.retryable).toContain("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true });
    expect((await failure(execute({ tokens: [tok(1)], ...msg }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const e = await failure(execute({ tokens: [tok(1)], ...msg }, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })));
    expect(e.code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout, not retryable (Expo takes no idempotency key)", async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const spy = spyOn(AbortSignal, "timeout").mockImplementation(() => real(1));
    const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>((r) => setTimeout(() => r(new Response("{}")), 300)) });
    try {
      const e = await failure(execute({ tokens: [tok(1)], ...msg }, ctx({ connections: conn({ apiBase: `http://127.0.0.1:${slow.port}` }) })));
      expect(e.code).toBe("timeout");
    } finally {
      spy.mockRestore();
      slow.stop(true);
    }
    expect(contract.retryable).not.toContain("timeout");
  });
});
