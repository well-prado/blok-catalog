// The home-assistant nodes against the fake Home Assistant: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import callAction from "../nodes/v1/home-assistant/call-action/call-action";
import callActionContract from "../nodes/v1/home-assistant/call-action/call-action.contract.json";
import getState from "../nodes/v1/home-assistant/get-state/get-state";
import getStateContract from "../nodes/v1/home-assistant/get-state/get-state.contract.json";
import listStates from "../nodes/v1/home-assistant/list-states/list-states";
import listStatesContract from "../nodes/v1/home-assistant/list-states/list-states.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-home-assistant-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "home-assistant": { ...conn, url: fake.url } },
  ...over,
});

describe("home-assistant/call-action@1", () => {
  const input = { action: "light.turn_on", entityId: "light.kitchen", data: { brightness: 180 } };

  test("POST /api/services/light/turn_on: what it sends and what it answers", async () => {
    const out = await callAction(input as any, ctx());
    expect(out).toEqual({ status: "done", changed: [ { entityId: "light.kitchen", state: "on", attributes: { brightness: 180 }, changedAt: "2026-12-24T10:00:00+00:00" } ] } as any);
    fits(out, callActionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/services/light/turn_on");
    expect(req.body).toEqual({ brightness: 180, entity_id: "light.kitchen" });
  });

  test("a step that has started before sends nothing: maybe_done", async () => {
    const out = await callAction(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_done");
    fits(out, callActionContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("home-assistant/get-state@1", () => {
  const input = { entityId: "light.kitchen" };

  test("GET /api/states/light.kitchen: what it sends and what it answers", async () => {
    const out = await getState(input as any, ctx());
    expect(out).toEqual({ entityId: "light.kitchen", state: "on", attributes: { brightness: 180 }, changedAt: "2026-12-24T10:00:00+00:00" } as any);
    fits(out, getStateContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/states/light.kitchen");
  });
});

describe("home-assistant/list-states@1", () => {
  const input = { domain: "light" };

  test("GET /api/states: what it sends and what it answers", async () => {
    const out = await listStates(input as any, ctx());
    expect(out).toEqual({ states: [ { entityId: "light.kitchen", state: "on", attributes: { brightness: 180 }, changedAt: "2026-12-24T10:00:00+00:00" } ] } as any);
    fits(out, listStatesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/states");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [callAction, { action: "light.turn_on", entityId: "light.kitchen", data: { brightness: 180 } }, callActionContract, "/api/services/light/turn_on"],
  [getState, { entityId: "light.kitchen" }, getStateContract, "/api/states/light.kitchen"],
  [listStates, { domain: "light" }, listStatesContract, "/api/states"],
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
    const e: any = await run(input, ctx({ connections: { "home-assistant": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
