// The seven nodes against the fake seven: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendSms from "../nodes/v1/seven/send-sms/send-sms";
import sendSmsContract from "../nodes/v1/seven/send-sms/send-sms.contract.json";
import getBalance from "../nodes/v1/seven/get-balance/get-balance";
import getBalanceContract from "../nodes/v1/seven/get-balance/get-balance.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-seven-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { seven: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("seven/send-sms@1", () => {
  const input = { to: "+5511999990000", text: "Your code is 1234" };

  test("POST /sms: what it sends and what it answers", async () => {
    const out = await sendSms(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "77229318510", price: 0.075, parts: 1 } as any);
    fits(out, sendSmsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/sms");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ to: "+5511999990000", text: "Your code is 1234" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendSms(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendSmsContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([
    [900, "unauthorized"],
    [{ success: "500", messages: [] }, "quota_exceeded"],
    [{ success: "202", messages: [] }, "invalid_input"],
  ])("HTTP 200 with %j: %s", async (body, code) => {
    fake.script({ path: "/sms", body });
    expect((await failure(sendSms(input, ctx()), sendSmsContract, conn)).code).toBe(code);
  });
});

describe("seven/get-balance@1", () => {
  const input = {};

  test("GET /balance: what it sends and what it answers", async () => {
    const out = await getBalance(input as any, ctx());
    expect(out).toEqual({ amount: 593.99, currency: "EUR" } as any);
    fits(out, getBalanceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/balance");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendSms, { to: "+5511999990000", text: "Your code is 1234" }, sendSmsContract, "/sms"],
  [getBalance, {}, getBalanceContract, "/balance"],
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

  test("a wrong key, which comes as HTTP 200 and the text 900: unauthorized", async () => {
    fake.script({ path, body: "900", times: 2 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("unauthorized");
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
    const e: any = await run(input, ctx({ connections: { seven: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
