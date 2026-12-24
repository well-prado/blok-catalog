// The mocean nodes against the fake Mocean: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendSms from "../nodes/v1/mocean/send-sms/send-sms";
import sendSmsContract from "../nodes/v1/mocean/send-sms/send-sms.contract.json";
import getSmsStatus from "../nodes/v1/mocean/get-sms-status/get-sms-status";
import getSmsStatusContract from "../nodes/v1/mocean/get-sms-status/get-sms-status.contract.json";
import sendCode from "../nodes/v1/mocean/send-code/send-code";
import sendCodeContract from "../nodes/v1/mocean/send-code/send-code.contract.json";
import checkCode from "../nodes/v1/mocean/check-code/check-code";
import checkCodeContract from "../nodes/v1/mocean/check-code/check-code.contract.json";
import getBalance from "../nodes/v1/mocean/get-balance/get-balance";
import getBalanceContract from "../nodes/v1/mocean/get-balance/get-balance.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiToken: "fake-mocean-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { mocean: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("mocean/send-sms@1", () => {
  const input = { to: "+60123456789", text: "Hi", sender: "ACME" };

  test("POST /sms: what it sends and what it answers", async () => {
    const out = await sendSms(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "cust1", provider: "mocean" } as any);
    fits(out, sendSmsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/sms");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ "mocean-from": "ACME", "mocean-to": "60123456789", "mocean-text": "Hi", "mocean-resp-format": "json" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendSms(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendSmsContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([[1, "unauthorized"], [2, "quota_exceeded"], [32, "rate_limited"], [28, "invalid_input"], [45, "upstream_unavailable"], [50, "provider_rejected"]])("the message refused with status %d: %s", async (status, code) => {
    fake.script({ path: "/sms", status: 202, body: { messages: [{ status, err_msg: "the reason given" }] } });
    const e = await failure(sendSms(input as any, ctx()), sendSmsContract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });
});

describe("mocean/get-sms-status@1", () => {
  const input = { id: "cust1" };

  test("GET /report/message: what it sends and what it answers", async () => {
    const out = await getSmsStatus(input as any, ctx());
    expect(out).toEqual({ state: "delivered" } as any);
    fits(out, getSmsStatusContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/report/message");
    expect(Object.fromEntries(req.query)).toEqual({ "mocean-msgid": "cust1", "mocean-resp-format": "json" });
  });
});

describe("mocean/send-code@1", () => {
  const input = { to: "60123456789", brand: "ACME", digits: 6 };

  test("POST /verify/req/sms: what it sends and what it answers", async () => {
    const out = await sendCode(input as any, ctx());
    expect(out).toEqual({ status: "sent", requestId: "r1" } as any);
    fits(out, sendCodeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/verify/req/sms");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ "mocean-to": "60123456789", "mocean-brand": "ACME", "mocean-code-length": "6", "mocean-resp-format": "json" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendCode(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendCodeContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([[1, "rate_limited"], [2, "unauthorized"], [18, "quota_exceeded"], [6, "invalid_input"]])("refused with verification status %d: %s", async (status, code) => {
    fake.script({ path: "/verify/req/sms", body: { status, err_msg: "the reason given" } });
    expect((await failure(sendCode(input as any, ctx()), sendCodeContract, conn)).code).toBe(code);
  });
});

describe("mocean/check-code@1", () => {
  const input = { requestId: "r1", code: "123456" };

  test("POST /verify/check: what it sends and what it answers", async () => {
    const out = await checkCode(input as any, ctx());
    expect(out).toEqual({ valid: true } as any);
    fits(out, checkCodeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/verify/check");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ "mocean-reqid": "r1", "mocean-code": "123456", "mocean-resp-format": "json" });
  });

  test("a wrong code is an answer; too many tries are a conflict", async () => {
    fake.script({ path: "/verify/check", body: { status: 16, err_msg: "wrong" } });
    expect(await checkCode(input as any, ctx())).toEqual({ valid: false });
    fake.script({ path: "/verify/check", body: { status: 15, err_msg: "too many" } });
    expect((await failure(checkCode(input as any, ctx()), checkCodeContract, conn)).code).toBe("conflict");
  });
});

describe("mocean/get-balance@1", () => {
  const input = {};

  test("GET /account/balance: what it sends and what it answers", async () => {
    const out = await getBalance(input as any, ctx());
    expect(out).toEqual({ balance: 100.5 } as any);
    fits(out, getBalanceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/account/balance");
    expect(Object.fromEntries(req.query)).toEqual({ "mocean-resp-format": "json" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendSms, { to: "+60123456789", text: "Hi", sender: "ACME" }, sendSmsContract, "/sms"],
  [getSmsStatus, { id: "cust1" }, getSmsStatusContract, "/report/message"],
  [sendCode, { to: "60123456789", brand: "ACME", digits: 6 }, sendCodeContract, "/verify/req/sms"],
  [checkCode, { requestId: "r1", code: "123456" }, checkCodeContract, "/verify/check"],
  [getBalance, {}, getBalanceContract, "/account/balance"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { mocean: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
