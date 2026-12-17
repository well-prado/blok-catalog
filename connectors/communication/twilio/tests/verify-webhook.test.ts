// twilio/verify-webhook@1: checks X-Twilio-Signature against vectors signed here with WebCrypto, as Twilio signs a
// webhook, and refuses anything tampered with.
import { expect, test } from "bun:test";
import { FAKE_AUTH_TOKEN, signWebhook } from "../fake/server";
import contract from "../nodes/v1/twilio/verify-webhook/verify-webhook.contract.json";
import execute from "../nodes/v1/twilio/verify-webhook/verify-webhook";

const ctx = (twilio: Record<string, unknown> = { accountSid: "AC1", authToken: FAKE_AUTH_TOKEN }) => ({ stepStarts: 1, connections: { twilio } });

// An inbound SMS as Twilio posts it, with a query string on the URL and non-ASCII text.
const url = "https://app.example.com/twilio/sms?tenant=acme&x=1";
const params = { MessageSid: "SM1", AccountSid: "AC1", From: "+15551234567", To: "+15557654321", Body: "olá ✓", NumMedia: "0" };

async function refused(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBe("twilio_bad_signature");
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_AUTH_TOKEN);
}

test("the signature Twilio would send is valid", async () => {
  const out = await execute({ url, params, signature: await signWebhook(url, params, FAKE_AUTH_TOKEN) }, ctx());
  expect(out).toEqual({ status: "valid" });
  expect(Object.keys(out)).toEqual(Object.keys(contract.output.properties));
});

test("a fixed known vector (checked with openssl dgst -sha1 -hmac key | base64)", async () => {
  // data = url + "" (no params): the classic HMAC test string.
  const out = await execute(
    { url: "The quick brown fox jumps over the lazy dog", signature: "3nybhbi3iqa8ino29wqQcBydtNk=" },
    ctx({ authToken: "key" }),
  );
  expect(out).toEqual({ status: "valid" });
});

test("parameters are sorted by name, case-sensitive, whatever order they came in", async () => {
  const signature = await signWebhook(url, params, FAKE_AUTH_TOKEN);
  const shuffled = Object.fromEntries(Object.entries(params).reverse());
  expect(await execute({ url, params: shuffled, signature }, ctx())).toEqual({ status: "valid" });
});

test("a GET webhook (no params) signs the URL alone", async () => {
  const signature = await signWebhook(url, {}, FAKE_AUTH_TOKEN);
  expect(await execute({ url, signature }, ctx())).toEqual({ status: "valid" });
});

test("a tampered body fails", async () => {
  const signature = await signWebhook(url, params, FAKE_AUTH_TOKEN);
  await refused(execute({ url, params: { ...params, Body: "ola ✓" }, signature }, ctx()));
  await refused(execute({ url, params: { ...params, Extra: "1" }, signature }, ctx()));
});

test("another URL fails", async () => {
  const signature = await signWebhook(url, params, FAKE_AUTH_TOKEN);
  await refused(execute({ url: url.replace("acme", "evil"), params, signature }, ctx()));
});

test("signed with another token fails", async () => {
  await refused(execute({ url, params, signature: await signWebhook(url, params, "another-token") }, ctx()));
});

test("a malformed header fails: empty, missing, truncated, not base64", async () => {
  const good = await signWebhook(url, params, FAKE_AUTH_TOKEN);
  for (const signature of ["", undefined as any, good.slice(0, -4), "!!!!", `${good}AAAA`]) await refused(execute({ url, params, signature }, ctx()));
});

test("no authToken in the connection: a configuration error, not a bad signature", async () => {
  const e: any = await execute({ url, params, signature: "x" }, ctx({ accountSid: "AC1" })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
});
