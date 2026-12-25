// The plivo nodes against the fake Plivo: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendSms from "../nodes/v1/plivo/send-sms/send-sms";
import sendSmsContract from "../nodes/v1/plivo/send-sms/send-sms.contract.json";
import getMessage from "../nodes/v1/plivo/get-message/get-message";
import getMessageContract from "../nodes/v1/plivo/get-message/get-message.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { authId: "fake-plivo-authid", authToken: "fake-plivo-authtoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { plivo: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("plivo/send-sms@1", () => {
  const input = { to: "+5511999990000", from: "+14155550100", text: "Your code is 1234" };

  test("POST /v1/Account/fake-plivo-authid/Message/: what it sends and what it answers", async () => {
    const out = await sendSms(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "db3ce55a" } as any);
    fits(out, sendSmsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/Account/fake-plivo-authid/Message/");
    expect(req.body).toEqual({ src: "+14155550100", dst: "+5511999990000", text: "Your code is 1234" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendSms(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendSmsContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("plivo/get-message@1", () => {
  const input = { id: "db3ce55a" };

  test("GET /v1/Account/fake-plivo-authid/Message/db3ce55a/: what it sends and what it answers", async () => {
    const out = await getMessage(input as any, ctx());
    expect(out).toEqual({ id: "db3ce55a", state: "delivered", errorCode: "000", to: "5511999990000", units: 1, price: "0.00140" } as any);
    fits(out, getMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/Account/fake-plivo-authid/Message/db3ce55a/");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendSms, { to: "+5511999990000", from: "+14155550100", text: "Your code is 1234" }, sendSmsContract, "/v1/Account/fake-plivo-authid/Message/"],
  [getMessage, { id: "db3ce55a" }, getMessageContract, "/v1/Account/fake-plivo-authid/Message/db3ce55a/"],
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
    const e: any = await run(input, ctx({ connections: { plivo: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

test("an answer without a message_uuid: upstream_unavailable, never a crash", async () => {
  fake.script({ path: "/v1/Account/fake-plivo-authid/Message/", status: 202, body: { api_id: "a", message: "message(s) queued" } });
  expect((await failure(sendSms({ to: "+5511999990000", from: "+14155550100", text: "Hi" }, ctx()), sendSmsContract, conn)).code).toBe("upstream_unavailable");
});
