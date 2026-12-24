// What Box sends to a webhook's address, signed and not.
import { describe, expect, test } from "bun:test";
import verifyWebhook from "../nodes/v1/box/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/box/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { box: {} },
  ...over,
});

describe("box/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { box: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"bEyJn1RkcjEcRYD1Mqx+HAbDYyX2QdtAM2gFFGvcack=","timestamp":"2026-02-02T02:40:00Z","body":"{\"type\":\"webhook_event\",\"id\":\"e1\",\"trigger\":\"FILE.UPLOADED\",\"created_at\":\"2026-02-01T18:40:00-08:00\",\"source\":{\"id\":\"9\",\"type\":\"file\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"trigger":"FILE.UPLOADED","source":{"id":"9","type":"file"},"event":{"type":"webhook_event","id":"e1","trigger":"FILE.UPLOADED","created_at":"2026-02-01T18:40:00-08:00","source":{"id":"9","type":"file"}}} as any);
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

  test("signed with the other key: its signature is enough", async () => {
    const out = await verifyWebhook({ ...input, signature: "x", secondary: input.signature }, hookCtx());
    expect(out.trigger).toBe("FILE.UPLOADED");
  });
});
