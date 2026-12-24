// What Xero sends to a webhook's address, signed and not.
import { describe, expect, test } from "bun:test";
import verifyWebhook from "../nodes/v1/xero/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/xero/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { xero: {} },
  ...over,
});

describe("xero/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ connections: { xero: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"MsmYAs5QIOmk1G8/gbmkj6Y3a29dUVAidftQR7CxeSg=","body":"{\"events\":[{\"resourceUrl\":\"https://api.xero.com/api.xro/2.0/Invoices/2437\",\"resourceId\":\"2437\",\"eventDateUtc\":\"2026-12-24T00:00:00.000\",\"eventType\":\"UPDATE\",\"eventCategory\":\"INVOICE\",\"tenantId\":\"t1\",\"tenantType\":\"ORGANISATION\"}],\"firstEventSequence\":1,\"lastEventSequence\":1}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"events":[{"category":"INVOICE","type":"UPDATE","resourceId":"2437","resourceUrl":"https://api.xero.com/api.xro/2.0/Invoices/2437","tenantId":"t1","at":"2026-12-24T00:00:00.000"}]} as any);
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
});
