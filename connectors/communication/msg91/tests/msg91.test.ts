// The msg91 nodes against the fake MSG91: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendSms from "../nodes/v1/msg91/send-sms/send-sms";
import sendSmsContract from "../nodes/v1/msg91/send-sms/send-sms.contract.json";
import sendOtp from "../nodes/v1/msg91/send-otp/send-otp";
import sendOtpContract from "../nodes/v1/msg91/send-otp/send-otp.contract.json";
import checkOtp from "../nodes/v1/msg91/check-otp/check-otp";
import checkOtpContract from "../nodes/v1/msg91/check-otp/check-otp.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { authKey: "fake-msg91-authkey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { msg91: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("msg91/send-sms@1", () => {
  const input = { templateId: "t1", recipients: [ { to: "919999999999", variables: { VAR1: "Ada" } } ] };

  test("POST /flow: what it sends and what it answers", async () => {
    const out = await sendSms(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "3763646c3058373530393938" } as any);
    fits(out, sendSmsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/flow");
    expect(req.body).toEqual({ template_id: "t1", short_url: "0", recipients: [ { mobiles: "919999999999", VAR1: "Ada" } ] });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendSms(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendSmsContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([["Invalid authkey", "unauthorized"], ["template id missing", "provider_rejected"]])("HTTP 200 with type error, %s: %s", async (message, code) => {
    fake.script({ path: "/flow", body: { type: "error", message } });
    expect((await failure(sendSms(input as any, ctx()), sendSmsContract, conn)).code).toBe(code);
  });
});

describe("msg91/send-otp@1", () => {
  const input = { templateId: "t2", to: "919999999999", digits: 6 };

  test("POST /otp: what it sends and what it answers", async () => {
    const out = await sendOtp(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "3763" } as any);
    fits(out, sendOtpContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/otp");
    expect(Object.fromEntries(req.query)).toEqual({ template_id: "t2", mobile: "919999999999", otp_length: "6" });
    expect(req.body).toEqual({});
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendOtp(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendOtpContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("msg91/check-otp@1", () => {
  const input = { to: "919999999999", code: "123456" };

  test("GET /otp/verify: what it sends and what it answers", async () => {
    const out = await checkOtp(input as any, ctx());
    expect(out).toEqual({ valid: true, reason: null } as any);
    fits(out, checkOtpContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/otp/verify");
    expect(Object.fromEntries(req.query)).toEqual({ otp: "123456", mobile: "919999999999" });
  });

  test("a wrong code is an answer, not an error", async () => {
    fake.script({ path: "/otp/verify", body: { message: "OTP not match", type: "error" } });
    const out = await checkOtp(input as any, ctx());
    expect(out.valid).toBe(false);
    expect(out.reason).toContain("OTP not match");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendSms, { templateId: "t1", recipients: [ { to: "919999999999", variables: { VAR1: "Ada" } } ] }, sendSmsContract, "/flow"],
  [sendOtp, { templateId: "t2", to: "919999999999", digits: 6 }, sendOtpContract, "/otp"],
  [checkOtp, { to: "919999999999", code: "123456" }, checkOtpContract, "/otp/verify"],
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
    const e: any = await run(input, ctx({ connections: { msg91: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
