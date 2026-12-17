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
  expect(out).toEqual({ status: "sent", to: "+15551234567", sid: `SM${"0".repeat(31)}1`, twilioStatus: "queued" });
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
  expect(out).toEqual({ status: "maybe_sent", to: "+15551234567" });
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

describe("errors", () => {
  test("neither from nor messagingServiceSid: twilio_refused (21603)", async () => {
    const e = await failure(execute({ to: "+15551234567", body: "hi" }, ctx()));
    expect(e.code).toBe("twilio_refused");
    expect(e.message).toContain("21603");
  });

  test("an invalid number: twilio_refused, in Twilio's words and code", async () => {
    const e = await failure(execute({ to: INVALID_NUMBER, from: "+15557654321", body: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "twilio_refused", message: `Invalid 'To' Phone Number: ${INVALID_NUMBER} (Twilio 21211)` });
  });

  test("a recipient who replied STOP: twilio_refused (21610)", async () => {
    const e = await failure(execute({ to: BLOCKED_NUMBER, from: "+15557654321", body: "hi" }, ctx()));
    expect(e.message).toContain("unsubscribed");
  });

  test("a wrong auth token: twilio_refused, and the message does not carry it", async () => {
    const wrong = { twilio: { accountSid: FAKE_ACCOUNT_SID, authToken: "wrong-auth-token", apiBase: fake.url } };
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "twilio_refused", message: "Authenticate (Twilio 20003)" });
    expect(e.message).not.toContain("wrong-auth-token");
  });

  test("429: twilio_rate_limited", async () => {
    fake.script({ path: PATH, status: 429, body: { code: 20429, message: "Too Many Requests", more_info: "https://www.twilio.com/docs/errors/20429", status: 429 } });
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "twilio_rate_limited", message: "Too Many Requests (Twilio 20429)" });
  });

  test("a 5xx: twilio_unreachable, the message may have been sent", async () => {
    fake.script({ path: PATH, status: 503 });
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx()));
    expect(e.code).toBe("twilio_unreachable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: twilio_unreachable", async () => {
    fake.script({ path: PATH, drop: true });
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx()));
    expect(e.code).toBe("twilio_unreachable");
  });

  test("nothing listening: twilio_unreachable", async () => {
    const down = { twilio: { accountSid: FAKE_ACCOUNT_SID, authToken: FAKE_AUTH_TOKEN, apiBase: "http://127.0.0.1:1" } };
    const e = await failure(execute({ to: "+15551234567", from: "+15557654321", body: "hi" }, ctx({ connections: down })));
    expect(e.code).toBe("twilio_unreachable");
  });
});
