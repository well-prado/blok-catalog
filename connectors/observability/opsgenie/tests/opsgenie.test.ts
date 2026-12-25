// The opsgenie nodes against the fake Opsgenie: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createAlert from "../nodes/v1/opsgenie/create-alert/create-alert";
import createAlertContract from "../nodes/v1/opsgenie/create-alert/create-alert.contract.json";
import acknowledgeAlert from "../nodes/v1/opsgenie/acknowledge-alert/acknowledge-alert";
import acknowledgeAlertContract from "../nodes/v1/opsgenie/acknowledge-alert/acknowledge-alert.contract.json";
import closeAlert from "../nodes/v1/opsgenie/close-alert/close-alert";
import closeAlertContract from "../nodes/v1/opsgenie/close-alert/close-alert.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {apiKey: "fake-opsgenie-key"};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { opsgenie: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("opsgenie/create-alert@1", () => {
  const input = {message: "Disk is full", priority: "P1", tags: ["db"]};

  test("POST /v2/alerts: what it sends and what it answers", async () => {
    const out = await createAlert(input as any, ctx());
    expect(out).toEqual({alias: "run_1:step", requestId: "req-1"} as any);
    fits(out, createAlertContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/alerts");
    expect(req.body).toEqual({message: "Disk is full", priority: "P1", tags: ["db"], alias: "run_1:step"});
  });

  test("an alias of the caller's own goes as it is", async () => {
    const out = await createAlert({ message: "Disk is full", alias: "disk-db1" }, ctx({ stepStarts: 2 }));
    expect(out).toEqual({ alias: "disk-db1", requestId: "req-1" });
    expect(fake.requests.at(-1)!.body.alias).toBe("disk-db1");
  });
});

describe("opsgenie/acknowledge-alert@1", () => {
  const input = {alias: "disk-db1", note: "Looking"};

  test("POST /v2/alerts/disk-db1/acknowledge: what it sends and what it answers", async () => {
    const out = await acknowledgeAlert(input as any, ctx());
    expect(out).toEqual({requestId: "req-1"} as any);
    fits(out, acknowledgeAlertContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/alerts/disk-db1/acknowledge");
    expect(Object.fromEntries(req.query)).toEqual({identifierType: "alias"});
    expect(req.body).toEqual({note: "Looking"});
  });

  test.each([
    ["neither alias nor id", {}],
    ["both alias and id", {alias: "a", id: "b"}],
  ])("%s: invalid_input, nothing sent", async (_, bad) => {
    expect((await failure(acknowledgeAlert(bad as any, ctx()), acknowledgeAlertContract, conn)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("opsgenie/close-alert@1", () => {
  const input = {alias: "disk-db1", note: "Fixed"};

  test("POST /v2/alerts/disk-db1/close: what it sends and what it answers", async () => {
    const out = await closeAlert(input as any, ctx());
    expect(out).toEqual({requestId: "req-1"} as any);
    fits(out, closeAlertContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/alerts/disk-db1/close");
    expect(Object.fromEntries(req.query)).toEqual({identifierType: "alias"});
    expect(req.body).toEqual({note: "Fixed"});
  });

  test.each([
    ["neither alias nor id", {}],
    ["both alias and id", {alias: "a", id: "b"}],
  ])("%s: invalid_input, nothing sent", async (_, bad) => {
    expect((await failure(closeAlert(bad as any, ctx()), closeAlertContract, conn)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createAlert, {message: "Disk is full", priority: "P1", tags: ["db"]}, createAlertContract, "/v2/alerts"],
  [acknowledgeAlert, {alias: "disk-db1", note: "Looking"}, acknowledgeAlertContract, "/v2/alerts/disk-db1/acknowledge"],
  [closeAlert, {alias: "disk-db1", note: "Fixed"}, closeAlertContract, "/v2/alerts/disk-db1/close"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [422, "invalid_input"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).not.toContain("fake-");
  });

  test("a wrong credential: unauthorized", async () => {
    const wrong = { opsgenie: { ...conn, apiKey: "fake-wrong", apiBase: fake.url } };
    expect((await failure(run(input, ctx({ connections: wrong })), contract, conn)).code).toBe("unauthorized");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { opsgenie: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
