// whatsapp-cloud/verify-webhook@1: checks X-Hub-Signature-256 against vectors signed here with WebCrypto, as Meta
// signs a webhook, and refuses anything tampered with.
import { expect, test } from "bun:test";
import { FAKE_APP_SECRET, signWebhook } from "../fake/server";
import contract from "../nodes/v1/whatsapp-cloud/verify-webhook/verify-webhook.contract.json";
import execute from "../nodes/v1/whatsapp-cloud/verify-webhook/verify-webhook";
import { fitsContract } from "./helpers";

const ctx = (whatsapp: Record<string, unknown> = { appSecret: FAKE_APP_SECRET }) => ({ stepStarts: 1, connections: { whatsapp } });

// A real-shaped inbound-message webhook, with non-ASCII text: the HMAC is over the UTF-8 bytes as they arrived.
const body = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ id: "1", changes: [{ field: "messages", value: { messages: [{ id: "wamid.IN1", type: "text", text: { body: "olá ✓" } }] } }] }],
});

async function refused(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBe("whatsapp_bad_signature");
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_APP_SECRET);
}

test("the signature Meta would send is valid", async () => {
  const out = await execute({ body, signature: await signWebhook(body, FAKE_APP_SECRET) }, ctx());
  expect(out).toEqual({ status: "valid" });
  fitsContract(out, contract);
});

test("a fixed known vector (checked with openssl dgst -sha256 -hmac key)", async () => {
  const signature = "sha256=f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8";
  const out = await execute({ body: "The quick brown fox jumps over the lazy dog", signature }, ctx({ appSecret: "key" }));
  expect(out).toEqual({ status: "valid" });
});

test("a tampered body fails", async () => {
  const signature = await signWebhook(body, FAKE_APP_SECRET);
  await refused(execute({ body: body.replace("olá", "ola"), signature }, ctx()));
});

test("a body signed with another secret fails", async () => {
  await refused(execute({ body, signature: await signWebhook(body, "another-secret") }, ctx()));
});

test("a malformed header fails: no prefix, wrong length, empty, not hex", async () => {
  const good = await signWebhook(body, FAKE_APP_SECRET);
  for (const signature of [good.slice(7), good.slice(0, -2), "", undefined as any, "sha256=", `sha256=${"z".repeat(64)}`, good.replace("sha256=", "sha1=")])
    await refused(execute({ body, signature }, ctx()));
});

test("no appSecret in the connection: a configuration error, not a bad signature", async () => {
  const e: any = await execute({ body, signature: await signWebhook(body, FAKE_APP_SECRET) }, ctx({})).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
});
