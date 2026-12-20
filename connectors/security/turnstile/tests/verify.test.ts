// turnstile/verify@1 against the fake Siteverify: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_SECRET, FAKE_TS, PASS_TOKEN, USED_TOKEN, startFakeTurnstile } from "../fake/server";
import contract from "../nodes/v1/turnstile/verify/verify.contract.json";
import execute from "../nodes/v1/turnstile/verify/verify";

const fake = startFakeTurnstile();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:captcha",
  attempt: 1,
  stepStarts: 1,
  connections: { turnstile: { secret: FAKE_SECRET, apiBase: fake.url } },
  ...over,
});
const form = (i = 0) => new URLSearchParams(String(fake.requests[i]!.body));

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_SECRET);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("a good token: ok, with Turnstile's action, hostname and time; secret, token and ip sent as a form", async () => {
  const out = await execute({ token: PASS_TOKEN, remoteIp: "203.0.113.7", action: "signup", hostname: "example.com" }, ctx());
  expect(out).toEqual({ ok: true, provider: "turnstile", action: "signup", hostname: "example.com", challengeTs: FAKE_TS, reasons: [] });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]!.headers.get("content-type")).toContain("application/x-www-form-urlencoded");
  expect(form().get("secret")).toBe(FAKE_SECRET);
  expect(form().get("response")).toBe(PASS_TOKEN);
  expect(form().get("remoteip")).toBe("203.0.113.7");
});

test("the stepKey goes as a UUID idempotency_key, the same on every retry: a retry gets the first verdict", async () => {
  await execute({ token: PASS_TOKEN }, ctx());
  const again = await execute({ token: PASS_TOKEN }, ctx({ attempt: 2, stepStarts: 2 }));
  expect(again.ok).toBe(true);
  const key = form(0).get("idempotency_key");
  expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(form(1).get("idempotency_key")).toBe(key);
  const other = await execute({ token: PASS_TOKEN }, ctx({ stepKey: "run_2:captcha" }));
  expect(other).toMatchObject({ ok: false, reasons: ["timeout-or-duplicate"] }); // another step spends it again
  expect(form(2).get("idempotency_key")).not.toBe(key);
});

test("outside a run (no stepKey) no idempotency_key is sent", async () => {
  await execute({ token: PASS_TOKEN }, ctx({ stepKey: null }));
  expect(form().has("idempotency_key")).toBe(false);
  expect(await execute({ token: PASS_TOKEN }, ctx({ stepKey: null }))).toMatchObject({ ok: false, reasons: ["timeout-or-duplicate"] });
});

describe("a refused token is an answer, not an error", () => {
  test("an invalid token: ok false with Turnstile's code", async () => {
    const out = await execute({ token: "forged" }, ctx());
    expect(out).toEqual({ ok: false, provider: "turnstile", reasons: ["invalid-input-response"] });
    fitsContract(out);
  });

  test("a spent token: timeout-or-duplicate", async () => {
    expect(await execute({ token: USED_TOKEN }, ctx())).toMatchObject({ ok: false, reasons: ["timeout-or-duplicate"] });
  });

  test("a token made for another action: action-mismatch", async () => {
    const out = await execute({ token: PASS_TOKEN, action: "login" }, ctx());
    expect(out).toMatchObject({ ok: false, action: "signup", reasons: ["action-mismatch"] });
  });

  test("a token solved on another site: hostname-mismatch", async () => {
    const out = await execute({ token: PASS_TOKEN, hostname: "evil.test" }, ctx());
    expect(out).toMatchObject({ ok: false, reasons: ["hostname-mismatch"] });
  });

  test("an empty token: missing-input-response, nothing sent", async () => {
    expect(await execute({ token: "" }, ctx())).toEqual({ ok: false, provider: "turnstile", reasons: ["missing-input-response"] });
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors", () => {
  test("a wrong secret: unauthorized, and the message does not carry it", async () => {
    const wrong = { turnstile: { secret: "wrong-secret-value", apiBase: fake.url } };
    const e = await failure(execute({ token: PASS_TOKEN }, ctx({ connections: wrong })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("invalid-input-secret");
    expect(e.message).not.toContain("wrong-secret-value");
  });

  test("no secret in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute({ token: PASS_TOKEN }, ctx({ connections: { turnstile: {} } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("bad-request: invalid_input", async () => {
    fake.script({ path: "/turnstile/v0/siteverify", body: { success: false, "error-codes": ["bad-request"] } });
    expect((await failure(execute({ token: PASS_TOKEN }, ctx()))).code).toBe("invalid_input");
  });

  test("internal-error: upstream_unavailable", async () => {
    fake.script({ path: "/turnstile/v0/siteverify", body: { success: false, "error-codes": ["internal-error"] } });
    expect((await failure(execute({ token: PASS_TOKEN }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/turnstile/v0/siteverify", status: 429 });
    expect((await failure(execute({ token: PASS_TOKEN }, ctx()))).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/turnstile/v0/siteverify", status: 503 });
    expect((await failure(execute({ token: PASS_TOKEN }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/turnstile/v0/siteverify", drop: true });
    expect((await failure(execute({ token: PASS_TOKEN }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("retryable: every code that means nothing was decided, and timeout (the idempotency_key makes a retry safe)", () => {
    expect(contract.retryable.sort()).toEqual(["rate_limited", "timeout", "upstream_unavailable"]);
  });
});
