// github/verify-webhook@1: X-Hub-Signature-256 is HMAC-SHA256 of the raw body under the webhook secret.
import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import contract from "../nodes/v1/github/verify-webhook/verify-webhook.contract.json";
import execute from "../nodes/v1/github/verify-webhook/verify-webhook";
import { failure, fits } from "./contract";

const SECRET = "fake-webhook-secret";
const ctx = (webhookSecret: string | null = SECRET) => ({ stepKey: null, attempt: 1, stepStarts: 1, connections: { github: webhookSecret === null ? {} : { webhookSecret } } });
const sign = (payload: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
const payload = JSON.stringify({ action: "opened", issue: { number: 1, title: "Olá ✓" } });

test("GitHub's documented example vector verifies", async () => {
  const signature = "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17";
  const out = await execute({ payload: "Hello, World!", signature }, ctx("It's a Secret to Everybody"));
  fits(out, contract.output);
  expect(out).toEqual({ verified: true });
});

test("a signature computed here over a UTF-8 body verifies", async () => {
  expect(await execute({ payload, signature: sign(payload) }, ctx())).toEqual({ verified: true });
});

test("a tampered body fails with github_bad_signature", async () => {
  const tampered = payload.replace('"opened"', '"closed"');
  const e = await failure(execute({ payload: tampered, signature: sign(payload) }, ctx()), contract, SECRET);
  expect(e.code).toBe("github_bad_signature");
});

test("a wrong secret, a missing prefix, an empty or a truncated signature: github_bad_signature", async () => {
  const good = sign(payload);
  for (const signature of [sign(payload, "other"), good.slice("sha256=".length), "", good.slice(0, -2), good.toUpperCase()])
    expect((await failure(execute({ payload, signature }, ctx()), contract, SECRET)).code).toBe("github_bad_signature");
});

test("no webhookSecret in the connection: a configuration error, not a bad signature", async () => {
  const e: any = await execute({ payload, signature: sign(payload) }, ctx(null)).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
});
