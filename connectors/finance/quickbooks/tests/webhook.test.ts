// What QuickBooks sends to a webhook's address, signed and not.
import { describe, expect, test } from "bun:test";
import verifyWebhook from "../nodes/v1/quickbooks/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/quickbooks/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { quickbooks: {} },
  ...over,
});

describe("quickbooks/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { quickbooks: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"Dd9hkPCVq4fZ82yXhfOg7/CpljeUVUC5s+uTogJqwYM=","body":"[{\"specversion\":\"1.0\",\"id\":\"e1\",\"source\":\"intuit.x\",\"type\":\"qbo.customer.created.v1\",\"time\":\"2026-11-18T16:08:22.702Z\",\"intuitentityid\":\"1234\",\"intuitaccountid\":\"310687\",\"data\":{}}]"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"changes":[{"entity":"customer","entityId":"1234","action":"create","realmId":"310687","at":"2026-11-18T16:08:22.702Z"}]} as any);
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

  test("the old format: the same answer", async () => {
    const body = "{\"eventNotifications\":[{\"realmId\":\"310687\",\"dataChangeEvent\":{\"entities\":[{\"id\":\"1234\",\"operation\":\"Create\",\"name\":\"Customer\",\"lastUpdated\":\"2026-11-18T16:08:22.702Z\"}]}}]}";
    const out = await verifyWebhook({ signature: "hWUOca24db8+j0JUcW/VKar7l/9OVlL3wSzEjde3J6g=", body }, hookCtx());
    expect(out).toEqual(await verifyWebhook(input, hookCtx()));
  });
});
