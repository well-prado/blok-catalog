// recaptcha/verify@1 against the fake siteverify: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BOT_TOKEN, FAKE_SECRET, FAKE_TS, HUMAN_TOKEN, USED_TOKEN, V2_TOKEN, startFakeRecaptcha } from "../fake/server";
import contract from "../nodes/v1/recaptcha/verify/verify.contract.json";
import execute from "../nodes/v1/recaptcha/verify/verify";

const fake = startFakeRecaptcha();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:captcha",
  attempt: 1,
  stepStarts: 1,
  connections: { recaptcha: { secret: FAKE_SECRET, apiBase: fake.url } },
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

test("a v3 human: ok with score, action, hostname and time; secret, token and ip sent as a form", async () => {
  const out = await execute({ token: HUMAN_TOKEN, remoteIp: "203.0.113.7", minScore: 0.5, expectedAction: "login" }, ctx());
  expect(out).toEqual({ ok: true, provider: "recaptcha", score: 0.9, action: "login", hostname: "example.com", challengeTs: FAKE_TS, reasons: [] });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]!.headers.get("content-type")).toContain("application/x-www-form-urlencoded");
  expect(form().get("secret")).toBe(FAKE_SECRET);
  expect(form().get("response")).toBe(HUMAN_TOKEN);
  expect(form().get("remoteip")).toBe("203.0.113.7");
});

describe("score and action are answers, not errors", () => {
  test("a score under minScore: ok false, score-below-threshold, with the score", async () => {
    const out = await execute({ token: BOT_TOKEN, minScore: 0.5 }, ctx());
    expect(out).toMatchObject({ ok: false, score: 0.1, reasons: ["score-below-threshold"] });
    fitsContract(out);
  });

  test("without minScore any score passes, and the caller reads it", async () => {
    expect(await execute({ token: BOT_TOKEN }, ctx())).toMatchObject({ ok: true, score: 0.1 });
  });

  test("the score equal to minScore passes", async () => {
    expect(await execute({ token: BOT_TOKEN, minScore: 0.1 }, ctx())).toMatchObject({ ok: true });
  });

  test("another action: action-mismatch (expectedAction)", async () => {
    expect(await execute({ token: HUMAN_TOKEN, expectedAction: "signup" }, ctx())).toMatchObject({ ok: false, action: "login", reasons: ["action-mismatch"] });
  });

  test("the interface's action means the same as expectedAction, and expectedAction wins", async () => {
    expect(await execute({ token: HUMAN_TOKEN, action: "signup" }, ctx())).toMatchObject({ ok: false, reasons: ["action-mismatch"] });
    expect(await execute({ token: HUMAN_TOKEN, action: "signup", expectedAction: "login" }, ctx())).toMatchObject({ ok: true });
  });

  test("a low score for another action: both reasons", async () => {
    const out = await execute({ token: BOT_TOKEN, minScore: 0.5, expectedAction: "signup" }, ctx());
    expect(out.reasons).toEqual(["score-below-threshold", "action-mismatch"]);
  });

  test("another hostname: hostname-mismatch", async () => {
    expect(await execute({ token: HUMAN_TOKEN, hostname: "evil.test" }, ctx())).toMatchObject({ ok: false, reasons: ["hostname-mismatch"] });
  });

  test("a v2 answer has no score: minScore does not refuse it", async () => {
    const out = await execute({ token: V2_TOKEN, minScore: 0.5 }, ctx());
    expect(out).toEqual({ ok: true, provider: "recaptcha", hostname: "example.com", challengeTs: FAKE_TS, reasons: [] });
  });
});

describe("a refused token is an answer, not an error", () => {
  test("an invalid token: ok false with Google's code", async () => {
    expect(await execute({ token: "forged" }, ctx())).toEqual({ ok: false, provider: "recaptcha", reasons: ["invalid-input-response"] });
  });

  test("a spent token: timeout-or-duplicate", async () => {
    expect(await execute({ token: USED_TOKEN }, ctx())).toMatchObject({ ok: false, reasons: ["timeout-or-duplicate"] });
  });

  test("an empty token: missing-input-response, nothing sent", async () => {
    expect(await execute({ token: "" }, ctx())).toMatchObject({ ok: false, reasons: ["missing-input-response"] });
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors", () => {
  test("a wrong secret: unauthorized, and the message does not carry it", async () => {
    const wrong = { recaptcha: { secret: "wrong-secret-value", apiBase: fake.url } };
    const e = await failure(execute({ token: HUMAN_TOKEN }, ctx({ connections: wrong })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("invalid-input-secret");
    expect(e.message).not.toContain("wrong-secret-value");
  });

  test("no secret in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute({ token: HUMAN_TOKEN }, ctx({ connections: { recaptcha: {} } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("a minScore outside 0..1: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ token: HUMAN_TOKEN, minScore: 2 }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("bad-request: invalid_input", async () => {
    fake.script({ path: "/recaptcha/api/siteverify", body: { success: false, "error-codes": ["bad-request"] } });
    expect((await failure(execute({ token: HUMAN_TOKEN }, ctx()))).code).toBe("invalid_input");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/recaptcha/api/siteverify", status: 429 });
    expect((await failure(execute({ token: HUMAN_TOKEN }, ctx()))).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/recaptcha/api/siteverify", status: 500 });
    expect((await failure(execute({ token: HUMAN_TOKEN }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: timeout, the token may be spent", async () => {
    fake.script({ path: "/recaptcha/api/siteverify", drop: true });
    expect((await failure(execute({ token: HUMAN_TOKEN }, ctx()))).code).toBe("timeout");
  });

  test("timeout is not retryable: siteverify takes no idempotency key and the token may be spent", () => {
    expect(contract.retryable.sort()).toEqual(["rate_limited", "upstream_unavailable"]);
  });
});
