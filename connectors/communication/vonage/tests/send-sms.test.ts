// vonage/send-sms@1 against the fake Vonage SMS API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BARRED_NUMBER, FAKE_API_KEY, FAKE_API_SECRET, NO_CREDIT_NUMBER, startFakeVonage } from "../fake/server";
import contract from "../nodes/v1/vonage/send-sms/send-sms.contract.json";
import execute, { networkError } from "../nodes/v1/vonage/send-sms/send-sms";

const fake = startFakeVonage();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:sms",
  attempt: 1,
  stepStarts: 1,
  connections: { vonage: { apiKey: FAKE_API_KEY, apiSecret: FAKE_API_SECRET, apiBase: fake.url } },
  ...over,
});
const input = { to: "+447700900000", text: "hello", sender: "Acme" };
const form = (i = 0) => Object.fromEntries(new URLSearchParams(fake.requests[i]!.body));

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_API_SECRET);
  return e as Error & { code: string };
}
function fitsContract(out: object) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}
// A send Vonage answered 200 with one part's status code.
const answer = (status: string, errorText = "x") =>
  fake.script({ path: "/sms/json", body: { "message-count": "1", messages: [{ to: "447700900000", status, "error-text": errorText }] } });

test("implements sms/send@1", () => {
  expect(contract.implements).toBe("sms/send@1");
  for (const k of ["to", "text", "sender"]) expect(Object.keys(contract.input.properties)).toContain(k);
  for (const k of ["id", "provider"]) expect(Object.keys(contract.output.properties)).toContain(k);
});

test("sends one form-encoded request, the number without +, and answers the first message id", async () => {
  const out = await execute(input, ctx());
  expect(out).toEqual({ status: "sent", provider: "vonage", to: "+447700900000", id: "0C00000020000001", parts: 1 });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({ method: "POST", path: "/sms/json" });
  expect(fake.requests[0]!.headers.get("content-type")).toContain("application/x-www-form-urlencoded");
  expect(form()).toEqual({ api_key: FAKE_API_KEY, api_secret: FAKE_API_SECRET, from: "Acme", to: "447700900000", text: "hello", "client-ref": "run_1:sms" });
});

test("text outside ASCII goes as type unicode", async () => {
  await execute({ ...input, text: "olá, ação" }, ctx());
  expect(form().type).toBe("unicode");
});

test("a long text is split by Vonage: parts counts them, id is the first", async () => {
  const out: any = await execute({ ...input, text: "x".repeat(400) }, ctx());
  expect(out).toMatchObject({ status: "sent", parts: 3 });
  expect(out.id).toMatch(/^0C0000002\d{7}$/);
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute(input, ctx({ stepStarts: 2 }));
  expect(out).toEqual({ status: "maybe_sent", provider: "vonage", to: "+447700900000", id: "run_1:sms" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends, with no client-ref", async () => {
  expect(await execute(input, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
  expect(form()["client-ref"]).toBeUndefined();
});

describe("errors", () => {
  test("no apiKey or apiSecret: unauthorized, nothing sent", async () => {
    for (const vonage of [{ apiKey: FAKE_API_KEY }, { apiSecret: FAKE_API_SECRET }])
      expect((await failure(execute(input, ctx({ connections: { vonage } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("a number not in E.164: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ ...input, to: "07700900000" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("no sender: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ to: input.to, text: "hi" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("status 4 (wrong secret): unauthorized, and the message does not carry the secret", async () => {
    const wrong = { vonage: { apiKey: FAKE_API_KEY, apiSecret: "wrong-vonage-secret", apiBase: fake.url } };
    const e = await failure(execute(input, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "Bad Credentials (Vonage status 4)" });
    expect(e.message).not.toContain("wrong-vonage-secret");
  });

  test("status 7 (number barred): provider_rejected", async () => {
    const e = await failure(execute({ ...input, to: BARRED_NUMBER }, ctx()));
    expect(e).toMatchObject({ code: "provider_rejected", message: "Number barred (Vonage status 7)" });
  });

  test("status 9 (no credit): quota_exceeded", async () => {
    expect((await failure(execute({ ...input, to: NO_CREDIT_NUMBER }, ctx()))).code).toBe("quota_exceeded");
  });

  test("each documented status maps to its common code", async () => {
    const want: Record<string, string> = {
      "1": "rate_limited", "2": "invalid_input", "3": "invalid_input", "5": "upstream_unavailable", "6": "invalid_input",
      "8": "forbidden", "10": "rate_limited", "11": "forbidden", "12": "invalid_input", "14": "unauthorized",
      "15": "invalid_input", "22": "invalid_input", "23": "invalid_input", "29": "forbidden", "32": "unauthorized",
      "33": "provider_rejected", "99": "provider_rejected",
    };
    for (const [status, code] of Object.entries(want)) {
      answer(status);
      expect([status, (await failure(execute(input, ctx()))).code]).toEqual([status, code]);
    }
  });

  test("a 429 from the HTTP layer: rate_limited", async () => {
    fake.script({ path: "/sms/json", status: 429 });
    expect((await failure(execute(input, ctx()))).code).toBe("rate_limited");
  });

  test("a 401 from the HTTP layer: unauthorized", async () => {
    fake.script({ path: "/sms/json", status: 401, body: { type: "https://developer.vonage.com/api-errors#unauthorized", title: "Unauthorized" } });
    expect((await failure(execute(input, ctx()))).code).toBe("unauthorized");
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: "/sms/json", status: 502 });
    const e = await failure(execute(input, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a 200 without messages: upstream_unavailable", async () => {
    fake.script({ path: "/sms/json", body: { unexpected: true } });
    expect((await failure(execute(input, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/sms/json", drop: true });
    expect((await failure(execute(input, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { vonage: { apiKey: FAKE_API_KEY, apiSecret: FAKE_API_SECRET, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute(input, ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });

  test("a fetch that timed out: timeout (not retried: the message may have gone out)", () => {
    expect((networkError(new DOMException("The operation timed out.", "TimeoutError")) as any).code).toBe("timeout");
  });

  test("retryable lists rate_limited and upstream_unavailable, not timeout (no idempotency key)", () => {
    expect(contract.retryable).toEqual(["rate_limited", "upstream_unavailable"]);
    expect(contract.errors).toContain("timeout");
  });
});
