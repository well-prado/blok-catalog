// sentry/capture@1 against the fake envelope endpoint: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_DSN, FAKE_KEY, parseEnvelope, startFakeSentry } from "../fake/server";
import contract from "../nodes/v1/sentry/capture/capture.contract.json";
import execute, { parseDsn } from "../nodes/v1/sentry/capture/capture";

const fake = startFakeSentry();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:report",
  attempt: 1,
  stepStarts: 1,
  connections: { sentry: { dsn: FAKE_DSN, apiBase: fake.url } },
  ...over,
});
const STACK = "TypeError: x is undefined\n    at charge (/app/nodes/pay.ts:10:5)\n    at async run (/app/engine.ts:3:1)";

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("sends one event in an envelope, signed with the DSN's key, and answers its id", async () => {
  const out = await execute(
    {
      error: { type: "TypeError", message: "x is undefined", stack: STACK },
      level: "fatal",
      tags: { route: "/pay" },
      extra: { orderId: 7 },
      user: { id: "u_1" },
      environment: "production",
      release: "shop@1.2.0",
      fingerprint: ["pay-x"],
    },
    ctx(),
  );
  expect(out).toEqual({ accepted: true, id: expect.stringMatching(/^[0-9a-f]{32}$/) });
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req.path).toBe("/api/42/envelope/");
  expect(req.headers.get("content-type")).toBe("application/x-sentry-envelope");
  expect(req.headers.get("x-sentry-auth")).toMatch(/^Sentry sentry_version=7, sentry_key=fakepublickey, sentry_client=/);
  const env = parseEnvelope(String(req.body));
  expect(env.header.event_id).toBe(out.id);
  expect(env.items[0]!.header).toMatchObject({ type: "event", content_type: "application/json" });
  const event = fake.events.get(out.id);
  expect(event).toMatchObject({
    event_id: out.id,
    level: "fatal",
    exception: { values: [{ type: "TypeError", value: "x is undefined" }] },
    tags: { route: "/pay", "blok.run_id": "run_1" },
    extra: { orderId: 7, "blok.step_key": "run_1:report", "blok.attempt": 1 },
    user: { id: "u_1" },
    environment: "production",
    release: "shop@1.2.0",
    fingerprint: ["pay-x"],
  });
  expect(typeof event.timestamp).toBe("number");
});

test("a V8 stack becomes frames, oldest first", async () => {
  const { id } = await execute({ error: { message: "x", stack: STACK } }, ctx());
  expect(fake.events.get(id).exception.values[0].stacktrace.frames).toEqual([
    { function: "async run", filename: "/app/engine.ts", lineno: 3, colno: 1 },
    { function: "charge", filename: "/app/nodes/pay.ts", lineno: 10, colno: 5 },
  ]);
});

test("another stack (Python) has no frames: it goes in extra.stack", async () => {
  const stack = 'Traceback (most recent call last):\n  File "x.py", line 1, in <module>\nValueError: bad';
  const { id } = await execute({ error: { type: "ValueError", message: "bad", stack } }, ctx());
  const event = fake.events.get(id);
  expect(event.exception.values[0].stacktrace).toBeUndefined();
  expect(event.extra.stack).toBe(stack);
});

test("level defaults to error and type to Error", async () => {
  const { id } = await execute({ error: { message: "boom" } }, ctx());
  expect(fake.events.get(id)).toMatchObject({ level: "error", exception: { values: [{ type: "Error", value: "boom" }] } });
});

test("the event_id comes from the stepKey: a retry sends the same id and Sentry keeps one event", async () => {
  const first = await execute({ error: { message: "boom" } }, ctx());
  const again = await execute({ error: { message: "boom" } }, ctx({ attempt: 2, stepStarts: 2 }));
  expect(again.id).toBe(first.id);
  expect(fake.requests).toHaveLength(2);
  expect(fake.events.size).toBe(1);
  const other = await execute({ error: { message: "boom" } }, ctx({ stepKey: "run_2:report" }));
  expect(other.id).not.toBe(first.id);
});

test("outside a run (no stepKey) every call gets a new random id and no run tags", async () => {
  const a = await execute({ error: { message: "boom" } }, ctx({ stepKey: null, runId: null, attempt: null }));
  const b = await execute({ error: { message: "boom" } }, ctx({ stepKey: null, runId: null, attempt: null }));
  expect(a.id).not.toBe(b.id);
  expect(fake.events.get(a.id).tags).toEqual({});
  expect(fake.events.get(a.id).extra).toEqual({});
});

describe("the DSN", () => {
  test("its host is the endpoint when there is no apiBase, a path prefix kept", () => {
    expect(parseDsn("https://k@sentry.example.com/sub/7")).toEqual({ key: "k", url: "https://sentry.example.com/sub/api/7/envelope/" });
    expect(parseDsn(FAKE_DSN)).toEqual({ key: FAKE_KEY, url: "https://o1.ingest.sentry.io/api/42/envelope/" });
    expect(parseDsn(FAKE_DSN, "http://127.0.0.1:5000/")).toEqual({ key: FAKE_KEY, url: "http://127.0.0.1:5000/api/42/envelope/" });
  });

  test("a DSN that is not one: unauthorized, nothing sent", async () => {
    for (const dsn of ["not a url", "https://o1.ingest.sentry.io/42", "https://k@o1.ingest.sentry.io/"]) {
      const e = await failure(execute({ error: { message: "boom" } }, ctx({ connections: { sentry: { dsn, apiBase: fake.url } } })));
      expect(e.code).toBe("unauthorized");
    }
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors", () => {
  test("an empty message: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ error: { message: "" } }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong key: unauthorized, in Sentry's words", async () => {
    const wrong = { sentry: { dsn: "https://wrongkey@o1.ingest.sentry.io/42", apiBase: fake.url } };
    const e = await failure(execute({ error: { message: "boom" } }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "Sentry: invalid api key" });
  });

  test("another project: forbidden", async () => {
    const other = { sentry: { dsn: `https://${FAKE_KEY}@o1.ingest.sentry.io/99`, apiBase: fake.url } };
    expect((await failure(execute({ error: { message: "boom" } }, ctx({ connections: other })))).code).toBe("forbidden");
  });

  test("400: invalid_input, in Sentry's words", async () => {
    fake.script({ path: "/api/*/envelope/", status: 400, body: { detail: "invalid event envelope" } });
    expect(await failure(execute({ error: { message: "boom" } }, ctx()))).toMatchObject({ code: "invalid_input", message: "Sentry: invalid event envelope" });
  });

  test("413 (an event too large): invalid_input", async () => {
    fake.script({ path: "/api/*/envelope/", status: 413 });
    expect((await failure(execute({ error: { message: "boom" } }, ctx()))).code).toBe("invalid_input");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/api/*/envelope/", status: 429 });
    const e = await failure(execute({ error: { message: "boom" } }, ctx()));
    expect(e.code).toBe("rate_limited");
  });

  test("429 for usage_exceeded: quota_exceeded", async () => {
    const quota = startFakeQuota();
    try {
      const conn = { sentry: { dsn: FAKE_DSN, apiBase: quota.url } };
      expect((await failure(execute({ error: { message: "boom" } }, ctx({ connections: conn })))).code).toBe("quota_exceeded");
    } finally {
      quota.stop();
    }
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/api/*/envelope/", status: 503 });
    expect((await failure(execute({ error: { message: "boom" } }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/api/*/envelope/", drop: true });
    expect((await failure(execute({ error: { message: "boom" } }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("timeout is retryable: the event_id from the stepKey makes a resend one event", () => {
    expect(contract.retryable.sort()).toEqual(["rate_limited", "timeout", "upstream_unavailable"]);
  });
});

// The kit scripts status and body only; Sentry's quota answer is told by its X-Sentry-Rate-Limits header.
function startFakeQuota() {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () =>
      new Response(null, { status: 429, headers: { "x-sentry-rate-limits": "60:error:organization:usage_exceeded", "retry-after": "60" } }),
  });
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}
