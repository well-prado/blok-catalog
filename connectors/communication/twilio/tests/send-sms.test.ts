// twilio/send-sms@1 against the fake Twilio REST API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BLOCKED_NUMBER, FAKE_ACCOUNT_SID, FAKE_AUTH_TOKEN, INVALID_NUMBER, startFakeTwilio } from "../fake/server";
import contract from "../nodes/v1/twilio/send-sms/send-sms.contract.json";
import execute from "../nodes/v1/twilio/send-sms/send-sms";

const fake = startFakeTwilio();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const PATH = `/2010-04-01/Accounts/${FAKE_ACCOUNT_SID}/Messages.json`;
const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:sms",
  attempt: 1,
  stepStarts: 1,
  connections: { twilio: { accountSid: FAKE_ACCOUNT_SID, authToken: FAKE_AUTH_TOKEN, apiBase: fake.url } },
  ...over,
});

// The thrown error, checked for a declared code and for never carrying the auth token.
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_AUTH_TOKEN);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("sends once, form-encoded with Basic auth, and answers the message sid", async () => {
  const out = await execute({ to: "+15551234567", from: "+15557654321", body: "olá & bye" }, ctx());
  expect(out).toEqual({ status: "sent", to: "+15551234567", sid: `SM${"0".repeat(31)}1`, twilioStatus: "queued", id: `SM${"0".repeat(31)}1`, provider: "twilio" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: PATH });
  expect(req.headers.get("content-type")).toContain("application/x-www-form-urlencoded");
  expect(req.headers.get("authorization")).toBe(`Basic ${btoa(`${FAKE_ACCOUNT_SID}:${FAKE_AUTH_TOKEN}`)}`);
  expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ To: "+15551234567", From: "+15557654321", Body: "olá & bye" });
});

test("through a messaging service: no From, and Twilio answers accepted", async () => {
  const out = await execute({ to: "+15551234567", messagingServiceSid: "MG123", body: "hi" }, ctx());
  expect(out).toMatchObject({ status: "sent", twilioStatus: "accepted" });
  expect(Object.fromEntries(new URLSearchParams(fake.requests[0]!.body))).toEqual({ To: "+15551234567", MessagingServiceSid: "MG123", Body: "hi" });
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", to: "+15551234567", id: "", provider: "twilio" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  const out = await execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx({ stepStarts: null, stepKey: null }));
  expect(out).toMatchObject({ status: "sent" });
});

test("no accountSid or authToken in the connection: a configuration error, nothing sent", async () => {
  for (const twilio of [{ accountSid: FAKE_ACCOUNT_SID }, { authToken: FAKE_AUTH_TOKEN }]) {
    const e: any = await execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx({ connections: { twilio } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined(); // not a business error: an unexpected 500
  }
  expect(fake.requests).toHaveLength(0);
});

test("sms/send@1's names: text is the body, sender the From", async () => {
  const out = await execute({ to: "+15551234567", sender: "+15557654321", text: "hi" }, ctx());
  expect(out).toMatchObject({ status: "sent", provider: "twilio" });
  expect(Object.fromEntries(new URLSearchParams(fake.requests[0]!.body))).toEqual({ To: "+15551234567", From: "+15557654321", Body: "hi" });
});

test("fits sms/send@1", async () => {
  const iface = await Bun.file(new URL("../../../../interfaces/sms/send@1.json", import.meta.url)).json();
  expect(contract.implements).toBe("sms/send@1");
  for (const f of iface.input.required) expect(Object.keys(contract.input.properties)).toContain(f);
  for (const f of contract.input.required) expect(Object.keys(iface.input.properties)).toContain(f);
  for (const f of iface.output.required) expect(contract.output.required).toContain(f);
});

describe("errors", () => {
  test("neither from nor messagingServiceSid: invalid_input before any request", async () => {
    const e = await failure(execute({ to: "+15551234567", body: "hi" }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("neither body nor text: invalid_input before any request", async () => {
    expect((await failure(execute({ to: "+15551234567", from: "+15557654321" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("Twilio's own 21603 (400): invalid_input", async () => {
    fake.script({ path: PATH, status: 400, body: { code: 21603, message: "A 'From' or 'MessagingServiceSid' parameter is required to send a message", status: 400 } });
    expect((await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx()))).code).toBe("invalid_input");
  });

  test("a trial account to an unverified number (21608): forbidden", async () => {
    fake.script({ path: PATH, status: 400, body: { code: 21608, message: "The number is unverified. Trial accounts cannot send messages to unverified numbers", status: 400 } });
    expect((await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx()))).code).toBe("forbidden");
  });

  test("an invalid number (21211): invalid_input, in Twilio's words and code", async () => {
    const e = await failure(execute({ to: INVALID_NUMBER, from: "+15557654321", body: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: `Invalid 'To' Phone Number: ${INVALID_NUMBER} (Twilio 21211)` });
  });

  test("a recipient who replied STOP (21610): provider_rejected", async () => {
    const e = await failure(execute({ to: BLOCKED_NUMBER, from: "+15557654321", body: "hi" }, ctx()));
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("unsubscribed");
  });

  test("a wrong auth token (401): unauthorized, and the message does not carry it", async () => {
    const wrong = { twilio: { accountSid: FAKE_ACCOUNT_SID, authToken: "wrong-auth-token", apiBase: fake.url } };
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "Authenticate (Twilio 20003)" });
    expect(e.message).not.toContain("wrong-auth-token");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: PATH, status: 429, body: { code: 20429, message: "Too Many Requests", more_info: "https://www.twilio.com/docs/errors/20429", status: 429 } });
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "rate_limited", message: "Too Many Requests (Twilio 20429)" });
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: PATH, status: 503 });
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true });
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { twilio: { accountSid: FAKE_ACCOUNT_SID, authToken: FAKE_AUTH_TOKEN, apiBase: "http://127.0.0.1:1" } };
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx({ connections: down })));
    expect(e.code).toBe("upstream_unavailable");
  });
});

test("an API key signs in instead of the auth token, for the same account", async () => {
  await execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx({ connections: { twilio: { accountSid: FAKE_ACCOUNT_SID, apiKeySid: "SK1", apiKeySecret: "fake-key", apiBase: fake.url } } })).catch(() => {});
  expect(fake.requests[0]!.path).toBe(PATH);
  expect(fake.requests[0]!.headers.get("authorization")).toBe(`Basic ${btoa("SK1:fake-key")}`);
});
