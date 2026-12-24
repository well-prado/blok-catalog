// The pushbullet nodes against the fake Pushbullet: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendPush from "../nodes/v1/pushbullet/send-push/send-push";
import sendPushContract from "../nodes/v1/pushbullet/send-push/send-push.contract.json";
import listDevices from "../nodes/v1/pushbullet/list-devices/list-devices";
import listDevicesContract from "../nodes/v1/pushbullet/list-devices/list-devices.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-pushbullet-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { pushbullet: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("pushbullet/send-push@1", () => {
  const input = { title: "Backup", body: "Done", url: "https://example.com", guid: "g1" };

  test("POST /v2/pushes: what it sends and what it answers", async () => {
    const out = await sendPush(input as any, ctx());
    expect(out).toEqual({ id: "ujpah72o0" } as any);
    fits(out, sendPushContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/pushes");
    expect(req.body).toEqual({ type: "link", title: "Backup", body: "Done", url: "https://example.com", guid: "g1" });
  });
});

describe("pushbullet/list-devices@1", () => {
  const input = {};

  test("GET /v2/devices: what it sends and what it answers", async () => {
    const out = await listDevices(input as any, ctx());
    expect(out).toEqual({ devices: [ { id: "d1", name: "Pixel", icon: "phone" } ] } as any);
    fits(out, listDevicesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/devices");
    expect(Object.fromEntries(req.query)).toEqual({ active: "true" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendPush, { title: "Backup", body: "Done", url: "https://example.com", guid: "g1" }, sendPushContract, "/v2/pushes"],
  [listDevices, {}, listDevicesContract, "/v2/devices"],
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
    const e: any = await run(input, ctx({ connections: { pushbullet: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
