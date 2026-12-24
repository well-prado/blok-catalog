// The twilio nodes against the fake Twilio: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/calls";
import sendWhatsapp from "../nodes/v1/twilio/send-whatsapp/send-whatsapp";
import sendWhatsappContract from "../nodes/v1/twilio/send-whatsapp/send-whatsapp.contract.json";
import makeCall from "../nodes/v1/twilio/make-call/make-call";
import makeCallContract from "../nodes/v1/twilio/make-call/make-call.contract.json";
import listMessages from "../nodes/v1/twilio/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/twilio/list-messages/list-messages.contract.json";
import lookupPhone from "../nodes/v1/twilio/lookup-phone/lookup-phone";
import lookupPhoneContract from "../nodes/v1/twilio/lookup-phone/lookup-phone.contract.json";
import sendCode from "../nodes/v1/twilio/send-code/send-code";
import sendCodeContract from "../nodes/v1/twilio/send-code/send-code.contract.json";
import checkCode from "../nodes/v1/twilio/check-code/check-code";
import checkCodeContract from "../nodes/v1/twilio/check-code/check-code.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accountSid: "fake-twilio-accountsid", authToken: "fake-twilio-authtoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { twilio: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("twilio/send-whatsapp@1", () => {
  const input = { to: "+5511999998888", from: "+14155238886", contentSid: "HX1", variables: { "1": "Ana" } };

  test("POST /2010-04-01/Accounts/fake-twilio-accountsid/Messages.json: what it sends and what it answers", async () => {
    const out = await sendWhatsapp(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageSid: "SM1", messageStatus: "queued" } as any);
    fits(out, sendWhatsappContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2010-04-01/Accounts/fake-twilio-accountsid/Messages.json");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ To: "whatsapp:+5511999998888", From: "whatsapp:+14155238886", ContentSid: "HX1", ContentVariables: "{\"1\":\"Ana\"}" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendWhatsapp(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendWhatsappContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("twilio/make-call@1", () => {
  const input = { to: "+5511999998888", from: "+15005550006", say: "Bom dia & boa sorte" };

  test("POST /2010-04-01/Accounts/fake-twilio-accountsid/Calls.json: what it sends and what it answers", async () => {
    const out = await makeCall(input as any, ctx());
    expect(out).toEqual({ status: "called", callSid: "CA1", callStatus: "queued" } as any);
    fits(out, makeCallContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2010-04-01/Accounts/fake-twilio-accountsid/Calls.json");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ To: "+5511999998888", From: "+15005550006", Twiml: "<Response><Say language=\"pt-BR\">Bom dia &#38; boa sorte</Say></Response>" });
  });

  test("a step that has started before sends nothing: maybe_called", async () => {
    const out = await makeCall(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_called");
    fits(out, makeCallContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("twilio/list-messages@1", () => {
  const input = { to: "+55" };

  test("GET /2010-04-01/Accounts/fake-twilio-accountsid/Messages.json: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { sid: "SM1", from: "+1", to: "+55", text: "Hi", status: "received", inbound: true, sentAt: "2026-12-01T00:00:00.000Z", media: 1 } ] } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/2010-04-01/Accounts/fake-twilio-accountsid/Messages.json");
    expect(Object.fromEntries(req.query)).toEqual({ To: "+55", PageSize: "50" });
  });
});

describe("twilio/lookup-phone@1", () => {
  const input = { phone: "+5511999998888", lineType: true };

  test("GET /v2/PhoneNumbers/%2B5511999998888: what it sends and what it answers", async () => {
    const out = await lookupPhone(input as any, ctx());
    expect(out).toEqual({ valid: true, phone: "+5511999998888", national: "(11) 99999-8888", country: "BR", lineType: "mobile", carrier: "Vivo" } as any);
    fits(out, lookupPhoneContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/PhoneNumbers/%2B5511999998888");
    expect(Object.fromEntries(req.query)).toEqual({ Fields: "line_type_intelligence" });
  });
});

describe("twilio/send-code@1", () => {
  const input = { serviceSid: "VA1", to: "+5511999998888", locale: "pt-BR" };

  test("POST /v2/Services/VA1/Verifications: what it sends and what it answers", async () => {
    const out = await sendCode(input as any, ctx());
    expect(out).toEqual({ status: "sent", verificationSid: "VE1" } as any);
    fits(out, sendCodeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/Services/VA1/Verifications");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ To: "+5511999998888", Channel: "sms", Locale: "pt-BR" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendCode(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendCodeContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("twilio/check-code@1", () => {
  const input = { serviceSid: "VA1", to: "+5511999998888", code: "123456" };

  test("POST /v2/Services/VA1/VerificationCheck: what it sends and what it answers", async () => {
    const out = await checkCode(input as any, ctx());
    expect(out).toEqual({ approved: true, reason: null } as any);
    fits(out, checkCodeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/Services/VA1/VerificationCheck");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ To: "+5511999998888", Code: "123456" });
  });

  test("a wrong code, and one Twilio no longer knows", async () => {
    fake.script({ path: "/v2/Services/VA1/VerificationCheck", status: 201, body: { status: "pending", valid: false } });
    expect(await checkCode(input, ctx())).toEqual({ approved: false, reason: "wrong_code" });
    expect(await checkCode({ ...input, serviceSid: "VA9" }, ctx())).toEqual({ approved: false, reason: "expired" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendWhatsapp, { to: "+5511999998888", from: "+14155238886", contentSid: "HX1", variables: { "1": "Ana" } }, sendWhatsappContract, "/2010-04-01/Accounts/fake-twilio-accountsid/Messages.json"],
  [makeCall, { to: "+5511999998888", from: "+15005550006", say: "Bom dia & boa sorte" }, makeCallContract, "/2010-04-01/Accounts/fake-twilio-accountsid/Calls.json"],
  [listMessages, { to: "+55" }, listMessagesContract, "/2010-04-01/Accounts/fake-twilio-accountsid/Messages.json"],
  [lookupPhone, { phone: "+5511999998888", lineType: true }, lookupPhoneContract, "/v2/PhoneNumbers/%2B5511999998888"],
  [sendCode, { serviceSid: "VA1", to: "+5511999998888", locale: "pt-BR" }, sendCodeContract, "/v2/Services/VA1/Verifications"],
  [checkCode, { serviceSid: "VA1", to: "+5511999998888", code: "123456" }, checkCodeContract, "/v2/Services/VA1/VerificationCheck"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    if (status === 404 && ["twilio/check-code@1"].includes(contract.id)) return; // for these, a missing one is an answer
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { twilio: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
