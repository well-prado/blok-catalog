// What Customer.io sends to a webhook's address, signed and not.
import { describe, expect, test } from "bun:test";
import verifyWebhook from "../nodes/v1/customer-io/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/customer-io/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "customer-io": {} },
  ...over,
});

describe("customer-io/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { "customer-io": { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"3701206164be824739d916a10beeedeea1d3bdfec13e24f403447a1411bd0e16","timestamp":"1770000000","body":"{\"event_id\":\"e1\",\"object_type\":\"email\",\"metric\":\"clicked\",\"timestamp\":1770000000,\"data\":{\"recipient\":\"ana@example.com\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"objectType":"email","metric":"clicked","event":{"event_id":"e1","object_type":"email","metric":"clicked","timestamp":1770000000,"data":{"recipient":"ana@example.com"}}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature, an old one: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
    expect(await code({}, hookCtx({ now: 1770000605000 }))).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});
