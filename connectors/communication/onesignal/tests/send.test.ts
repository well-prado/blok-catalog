// onesignal/send@1 against the fake OneSignal API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { FAKE_API_KEY, FAKE_APP_ID, GONE_PREFIX, startFakeOneSignal } from "../fake/server";
import contract from "../nodes/v1/onesignal/send/send.contract.json";
import execute from "../nodes/v1/onesignal/send/send";

const fake = startFakeOneSignal();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ onesignal: { appId: FAKE_APP_ID, apiKey: FAKE_API_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:push", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const msg = { title: "Order shipped", body: "It is on its way" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function failure(p: Promise<unknown>, secret = FAKE_API_KEY) {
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
}

test("sends one notification to the subscription ids, with the API key and an idempotency key, and answers its id", async () => {
  const out = await execute({ tokens: ["sub-1", "sub-2"], ...msg, data: { orderId: "42" }, badge: 4 }, ctx());
  expect(out).toEqual({ status: "sent", sent: 2, failed: [], id: "00000000-0000-4000-8000-000000000001" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: "/notifications" });
  expect(r.query.get("c")).toBe("push");
  expect(r.headers.get("authorization")).toBe(`Key ${FAKE_API_KEY}`);
  expect(r.body).toMatchObject({
    app_id: FAKE_APP_ID,
    target_channel: "push",
    include_subscription_ids: ["sub-1", "sub-2"],
    headings: { en: msg.title },
    contents: { en: msg.body },
    data: { orderId: "42" },
    ios_badgeType: "SetTo",
    ios_badgeCount: 4,
  });
  expect(r.body.idempotency_key).toMatch(UUID);
  expect(r.body.included_segments).toBeUndefined();
});

test("the idempotency key comes from the step key: a replayed step gets the first notification back", async () => {
  const first = await execute({ tokens: ["sub-1"], ...msg }, ctx());
  const again = await execute({ tokens: ["sub-1"], ...msg }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(again).toEqual(first);
  const [a, b] = fake.requests.map((r) => r.body.idempotency_key);
  expect(b).toBe(a);
  await execute({ tokens: ["sub-1"], ...msg }, ctx({ stepKey: "run_2:push" }));
  expect(fake.requests[2]!.body.idempotency_key).not.toBe(a);
});

test("outside a run (stepKey null) it sends with a fresh idempotency key", async () => {
  await execute({ tokens: ["sub-1"], ...msg }, ctx({ stepKey: null, stepStarts: null }));
  await execute({ tokens: ["sub-1"], ...msg }, ctx({ stepKey: null, stepStarts: null }));
  const [a, b] = fake.requests.map((r) => r.body.idempotency_key);
  expect(a).toMatch(UUID);
  expect(b).not.toBe(a);
});

test("to segments instead of tokens: included_segments, sent 0, the notification id", async () => {
  const out = await execute({ tokens: [], segments: ["Subscribed Users"], ...msg }, ctx());
  expect(out).toEqual({ status: "sent", sent: 0, failed: [], id: expect.stringMatching(/^0000/) });
  fitsContract(out);
  expect(fake.requests[0]!.body.included_segments).toEqual(["Subscribed Users"]);
  expect(fake.requests[0]!.body.include_subscription_ids).toBeUndefined();
  expect(fake.requests[0]!.body.ios_badgeType).toBeUndefined();
});

test("unsubscribed ids (invalid_player_ids) are failed as expired; the rest are sent", async () => {
  const out = await execute({ tokens: ["sub-1", `${GONE_PREFIX}2`], ...msg }, ctx());
  expect(out).toMatchObject({ status: "sent", sent: 1, failed: [{ token: `${GONE_PREFIX}2`, reason: "expired" }] });
  fitsContract(out);
});

test("all ids unsubscribed (Message Not Sent): every token expired, no id", async () => {
  const out = await execute({ tokens: [`${GONE_PREFIX}1`, `${GONE_PREFIX}2`], ...msg }, ctx());
  expect(out).toEqual({
    status: "sent",
    sent: 0,
    failed: [
      { token: `${GONE_PREFIX}1`, reason: "expired" },
      { token: `${GONE_PREFIX}2`, reason: "expired" },
    ],
  });
  fitsContract(out);
});

describe("errors", () => {
  test("neither tokens nor segments, or both: invalid_input, nothing sent", async () => {
    for (const input of [{ tokens: [], ...msg }, { tokens: ["sub-1"], segments: ["All"], ...msg }]) {
      expect((await failure(execute(input, ctx()))).code).toBe("invalid_input");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("a connection without appId or apiKey: unauthorized, nothing sent", async () => {
    for (const over of [{ appId: undefined }, { apiKey: undefined }]) {
      expect((await failure(execute({ tokens: ["sub-1"], ...msg }, ctx({ connections: conn(over) })))).code).toBe("unauthorized");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong API key: 401 unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ tokens: ["sub-1"], ...msg }, ctx({ connections: conn({ apiKey: "wrong-key-123" }) })), "wrong-key-123");
    expect(e.code).toBe("unauthorized");
  });

  test("an unknown app id: 400 invalid_input, in OneSignal's words", async () => {
    const e = await failure(execute({ tokens: ["sub-1"], ...msg }, ctx({ connections: conn({ appId: "nope" }) })));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("app_id not found");
  });

  test("a Message Not Sent that is not about subscriptions: invalid_input", async () => {
    fake.script({ path: "/notifications", status: 200, body: { id: "", errors: ["Segment not found"] } });
    expect((await failure(execute({ tokens: [], segments: ["Nope"], ...msg }, ctx()))).code).toBe("invalid_input");
  });

  test("403 (not on this plan): forbidden", async () => {
    fake.script({ path: "/notifications", status: 403, body: { errors: ["This API is not available for applications on your plan."] } });
    expect((await failure(execute({ tokens: ["sub-1"], ...msg }, ctx()))).code).toBe("forbidden");
  });

  test("404: not_found", async () => {
    fake.script({ path: "/notifications", status: 404, body: { errors: ["Not Found"] } });
    expect((await failure(execute({ tokens: ["sub-1"], ...msg }, ctx()))).code).toBe("not_found");
  });

  test("429: rate_limited with Retry-After, retryable", async () => {
    fake.script({ path: "/notifications", status: 429, body: { errors: ["API rate limit exceeded"] } });
    const e = await failure(execute({ tokens: ["sub-1"], ...msg }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("API rate limit exceeded");
    expect(contract.retryable).toContain("rate_limited");
  });

  test("5xx: upstream_unavailable, retryable", async () => {
    fake.script({ path: "/notifications", status: 503, body: { errors: ["Service Unavailable"] } });
    expect((await failure(execute({ tokens: ["sub-1"], ...msg }, ctx()))).code).toBe("upstream_unavailable");
    expect(contract.retryable).toContain("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable; the retry with the same key sends once", async () => {
    fake.script({ path: "/notifications", drop: true });
    expect((await failure(execute({ tokens: ["sub-1"], ...msg }, ctx()))).code).toBe("upstream_unavailable");
    expect(await execute({ tokens: ["sub-1"], ...msg }, ctx({ attempt: 2, stepStarts: 2 }))).toMatchObject({ sent: 1 });
  });

  test("nothing listening: upstream_unavailable", async () => {
    const e = await failure(execute({ tokens: ["sub-1"], ...msg }, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })));
    expect(e.code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout, retryable (the idempotency key makes a retry safe)", async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const spy = spyOn(AbortSignal, "timeout").mockImplementation(() => real(1));
    const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>((r) => setTimeout(() => r(Response.json({ id: "x" })), 300)) });
    try {
      const e = await failure(execute({ tokens: ["sub-1"], ...msg }, ctx({ connections: conn({ apiBase: `http://127.0.0.1:${slow.port}` }) })));
      expect(e.code).toBe("timeout");
    } finally {
      spy.mockRestore();
      slow.stop(true);
    }
    expect(contract.retryable).toContain("timeout");
  });
});
