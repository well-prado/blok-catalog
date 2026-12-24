// The wise nodes against the fake Wise: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import getRate from "../nodes/v1/wise/get-rate/get-rate";
import getRateContract from "../nodes/v1/wise/get-rate/get-rate.contract.json";
import listBalances from "../nodes/v1/wise/list-balances/list-balances";
import listBalancesContract from "../nodes/v1/wise/list-balances/list-balances.contract.json";
import createQuote from "../nodes/v1/wise/create-quote/create-quote";
import createQuoteContract from "../nodes/v1/wise/create-quote/create-quote.contract.json";
import createTransfer from "../nodes/v1/wise/create-transfer/create-transfer";
import createTransferContract from "../nodes/v1/wise/create-transfer/create-transfer.contract.json";
import getTransfer from "../nodes/v1/wise/get-transfer/get-transfer";
import getTransferContract from "../nodes/v1/wise/get-transfer/get-transfer.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiToken: "fake-wise-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { wise: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("wise/get-rate@1", () => {
  const input = { source: "EUR", target: "BRL" };

  test("GET /rates: what it sends and what it answers", async () => {
    const out = await getRate(input as any, ctx());
    expect(out).toEqual({ rate: 6.25, at: "2026-01-01T00:00:00Z" } as any);
    fits(out, getRateContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/rates");
    expect(Object.fromEntries(req.query)).toEqual({ source: "EUR", target: "BRL" });
  });
});

describe("wise/list-balances@1", () => {
  const input = { profileId: "101" };

  test("GET /profiles/101/balances: what it sends and what it answers", async () => {
    const out = await listBalances(input as any, ctx());
    expect(out).toEqual({ balances: [ { id: "200", currency: "EUR", amount: 310.5, reserved: 0, type: "STANDARD", name: null } ] } as any);
    fits(out, listBalancesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/profiles/101/balances");
    expect(Object.fromEntries(req.query)).toEqual({ types: "STANDARD,SAVINGS" });
  });
});

describe("wise/create-quote@1", () => {
  const input = { profileId: "101", source: "GBP", target: "USD", sourceAmount: 100 };

  test("POST /profiles/101/quotes: what it sends and what it answers", async () => {
    const out = await createQuote(input as any, ctx());
    expect(out).toEqual({ id: "q1", rate: 1.25, sourceAmount: 100, targetAmount: 124.5, fee: 0.4, expiresAt: "2026-01-01T00:00:00Z" } as any);
    fits(out, createQuoteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/profiles/101/quotes");
    expect(req.body).toEqual({ sourceCurrency: "GBP", targetCurrency: "USD", sourceAmount: 100 });
  });
});

describe("wise/create-transfer@1", () => {
  const input = { quoteId: "q1", recipientId: 8692237, reference: "Invoice 1", transactionId: "6a2b1c3d-0000-4000-8000-000000000001" };

  test("POST /transfers: what it sends and what it answers", async () => {
    const out = await createTransfer(input as any, ctx());
    expect(out).toEqual({ id: "16521632", status: "incoming_payment_waiting", sourceCurrency: "GBP", sourceAmount: 100, targetCurrency: "USD", targetAmount: 125, rate: 1.25 } as any);
    fits(out, createTransferContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/transfers");
    expect(req.body).toEqual({ targetAccount: 8692237, quoteUuid: "q1", customerTransactionId: "6a2b1c3d-0000-4000-8000-000000000001", details: { reference: "Invoice 1" } });
  });

  test("no transactionId: a UUID of the step's key, the same on a retry", async () => {
    const { transactionId: _, ...rest } = input;
    await createTransfer(rest, ctx());
    await createTransfer(rest, ctx({ stepStarts: 2 }));
    const ids = fake.requests.map((r) => r.body.customerTransactionId);
    expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(ids[1]).toBe(ids[0]);
  });
});

describe("wise/get-transfer@1", () => {
  const input = { id: "16521632" };

  test("GET /transfers/16521632: what it sends and what it answers", async () => {
    const out = await getTransfer(input as any, ctx());
    expect(out).toEqual({ id: "16521632", status: "incoming_payment_waiting", sourceCurrency: "GBP", sourceAmount: 100, targetCurrency: "USD", targetAmount: 125, rate: 1.25 } as any);
    fits(out, getTransferContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/transfers/16521632");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getRate, { source: "EUR", target: "BRL" }, getRateContract, "/rates"],
  [listBalances, { profileId: "101" }, listBalancesContract, "/profiles/101/balances"],
  [createQuote, { profileId: "101", source: "GBP", target: "USD", sourceAmount: 100 }, createQuoteContract, "/profiles/101/quotes"],
  [createTransfer, { quoteId: "q1", recipientId: 8692237, reference: "Invoice 1", transactionId: "6a2b1c3d-0000-4000-8000-000000000001" }, createTransferContract, "/transfers"],
  [getTransfer, { id: "16521632" }, getTransferContract, "/transfers/16521632"],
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
    const e: any = await run(input, ctx({ connections: { wise: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
