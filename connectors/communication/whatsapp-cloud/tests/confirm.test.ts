// What WhatsApp sends to a webhook's address, signed and not.
import { describe, expect, test } from "bun:test";
import confirmWebhook from "../nodes/v1/whatsapp-cloud/confirm-webhook/confirm-webhook";
import confirmWebhookContract from "../nodes/v1/whatsapp-cloud/confirm-webhook/confirm-webhook.contract.json";
import { failure, fits } from "./contract";

const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { whatsapp: {} },
  ...over,
});

describe("whatsapp-cloud/confirm-webhook@1", () => {
  const query = {"hub.mode":"subscribe","hub.verify_token":"fake-verify","hub.challenge":"1158201444"};
  const c = ctx({ connections: { "whatsapp": { verifyToken: "fake-verify" } } });

  test("the right token: the challenge, as plain text", async () => {
    const out = await confirmWebhook({ query }, c);
    expect(out).toEqual({"$http":{"status":200,"headers":{"content-type":"text/plain","x-content-type-options":"nosniff"},"rawText":"1158201444"}});
    fits(out, confirmWebhookContract.output);
  });

  test("another token: forbidden; another GET: invalid_input; no token: a configuration error", async () => {
    const code = (q: any) => confirmWebhook({ query: q }, c).catch((e: any) => e.code);
    expect(await code({ ...query, "hub.verify_token": "x" })).toBe("forbidden");
    expect(await code({})).toBe("invalid_input");
    const e: any = await confirmWebhook({ query }, ctx()).catch((e) => e);
    expect(e.message).toContain("verifyToken");
  });
});
