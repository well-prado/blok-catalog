// The pushover nodes against the fake Pushover: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendMessage from "../nodes/v1/pushover/send-message/send-message";
import sendMessageContract from "../nodes/v1/pushover/send-message/send-message.contract.json";
import getReceipt from "../nodes/v1/pushover/get-receipt/get-receipt";
import getReceiptContract from "../nodes/v1/pushover/get-receipt/get-receipt.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-pushover-token", user: "fake-pushover-user" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { pushover: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("pushover/send-message@1", () => {
  const input = { message: "Disk is full", priority: 2 };

  test("POST /1/messages.json: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", requestId: "r1", receipt: "rc1" } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/1/messages.json");
    expect(req.body).toEqual({ token: "fake-pushover-token", user: "fake-pushover-user", message: "Disk is full", priority: 2, retry: 60, expire: 3600 });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong user key: unauthorized", async () => {
    fake.script({ path: "/1/messages.json", status: 400, body: { user: "invalid", errors: ["user identifier is invalid"], status: 0 } });
    expect((await failure(sendMessage(input, ctx()), sendMessageContract, conn)).code).toBe("unauthorized");
  });
});

describe("pushover/get-receipt@1", () => {
  const input = { receipt: "rc1" };

  test("GET /1/receipts/rc1.json: what it sends and what it answers", async () => {
    const out = await getReceipt(input as any, ctx());
    expect(out).toEqual({ acknowledged: true, acknowledgedAt: 1767225600, acknowledgedBy: "u1", expired: false } as any);
    fits(out, getReceiptContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/1/receipts/rc1.json");
    expect(Object.fromEntries(req.query)).toEqual({ token: "fake-pushover-token" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendMessage, { message: "Disk is full", priority: 2 }, sendMessageContract, "/1/messages.json"],
  [getReceipt, { receipt: "rc1" }, getReceiptContract, "/1/receipts/rc1.json"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "quota_exceeded"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { pushover: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
