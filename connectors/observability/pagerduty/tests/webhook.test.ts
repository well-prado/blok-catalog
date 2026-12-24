// What PagerDuty sends to a webhook's address, signed and not.
import { describe, expect, test } from "bun:test";
import verifyWebhook from "../nodes/v1/pagerduty/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/pagerduty/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { pagerduty: {} },
  ...over,
});

describe("pagerduty/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { pagerduty: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"v1=50ac880f1ace6869637f60d69b2843d3b5b34adc9cd7ddbaf5e7025e488db75b","body":"{\"event\":{\"id\":\"e1\",\"event_type\":\"incident.triggered\",\"resource_type\":\"incident\",\"occurred_at\":\"2026-12-24T00:00:00Z\",\"data\":{\"id\":\"Q1\",\"title\":\"Down\"}}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"incident.triggered","at":"2026-12-24T00:00:00Z","data":{"id":"Q1","title":"Down"}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });

  test("two signatures while the secret changes: one is enough", async () => {
    const out = await verifyWebhook({ ...input, signature: `v1=0000,${input.signature}` }, hookCtx());
    expect(out.type).toBe("incident.triggered");
  });
});
