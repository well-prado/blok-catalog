// The grafana-oncall nodes against the fake Grafana OnCall: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendAlert from "../nodes/v1/grafana-oncall/send-alert/send-alert";
import sendAlertContract from "../nodes/v1/grafana-oncall/send-alert/send-alert.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { webhookUrl: `${fake.url}/integrations/v1/formatted_webhook/fake-oncall-token/` };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "grafana-oncall": conn },
  ...over,
});

describe("grafana-oncall/send-alert@1", () => {
  const input = {title: "Disk is full", message: "db1 has 2% left", link: "https://example.com/db1"};

  test("POST /integrations/v1/formatted_webhook/<token>/: what it sends and what it answers", async () => {
    const out = await sendAlert(input as any, ctx());
    expect(out).toEqual({alertUid: "run_1:step"} as any);
    fits(out, sendAlertContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/integrations/v1/formatted_webhook/fake-oncall-token/");
    expect(req.body).toEqual({alert_uid: "run_1:step", title: "Disk is full", message: "db1 has 2% left", state: "alerting", link_to_upstream_details: "https://example.com/db1"});
  });

  test.each([
    ["state ok with no alertUid", {title: "x", state: "ok"}],
  ])("%s: invalid_input, nothing sent", async (_, bad) => {
    expect((await failure(sendAlert(bad as any, ctx()), sendAlertContract, conn)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("state ok resolves the alert it names", async () => {
    expect(await sendAlert({ title: "Disk is fine", state: "ok", alertUid: "disk-db1" }, ctx())).toEqual({ alertUid: "disk-db1" });
    expect(fake.requests.at(-1)!.body).toEqual({ alert_uid: "disk-db1", title: "Disk is fine", state: "ok" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendAlert, {title: "Disk is full", message: "db1 has 2% left", link: "https://example.com/db1"}, sendAlertContract, "/integrations/v1/formatted_webhook/fake-oncall-token/"],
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

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { "grafana-oncall": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
