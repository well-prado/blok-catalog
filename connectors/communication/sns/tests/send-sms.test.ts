// sns/send-sms@1 against the fake SNS Query API, which checks each request's SigV4 signature.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_ACCESS_KEY_ID, FAKE_REGION, FAKE_SECRET, OPTED_OUT_NUMBER, startFakeSns } from "../fake/server";
import contract from "../nodes/v1/sns/send-sms/send-sms.contract.json";
import execute, { networkError } from "../nodes/v1/sns/send-sms/send-sms";

const fake = startFakeSns();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({
  sns: { accessKeyId: FAKE_ACCESS_KEY_ID, secretAccessKey: FAKE_SECRET, region: FAKE_REGION, apiBase: fake.url, ...over },
});
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:sms", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const input = { to: "+5511999990000", text: "olá & bye" };
const form = () => Object.fromEntries(new URLSearchParams(fake.requests[0]!.body));

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_SECRET);
  return e as Error & { code: string };
}
function fitsContract(out: object) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

test("implements sms/send@1", () => {
  expect(contract.implements).toBe("sms/send@1");
  for (const k of ["to", "text", "sender"]) expect(Object.keys(contract.input.properties)).toContain(k);
  for (const k of ["id", "provider"]) expect(Object.keys(contract.output.properties)).toContain(k);
});

test("publishes to the phone number with a valid SigV4 signature and answers the MessageId", async () => {
  const out = await execute(input, ctx());
  expect(out).toEqual({ status: "sent", provider: "sns", to: "+5511999990000", id: "00000000-0000-0000-0000-000000000001" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: "/" });
  expect(req.headers.get("content-type")).toBe("application/x-www-form-urlencoded; charset=utf-8");
  expect(req.headers.get("authorization")).toStartWith(`AWS4-HMAC-SHA256 Credential=${FAKE_ACCESS_KEY_ID}/`);
  expect(req.headers.get("authorization")).toContain(`/${FAKE_REGION}/sns/aws4_request, SignedHeaders=content-type;host;x-amz-date,`);
  expect(form()).toEqual({ Action: "Publish", Version: "2010-03-31", PhoneNumber: "+5511999990000", Message: "olá & bye" });
});

test("sender, smsType and originationNumber go as SNS message attributes", async () => {
  await execute({ ...input, sender: "ACME", smsType: "Transactional", originationNumber: "+15555550100" }, ctx());
  expect(form()).toMatchObject({
    "MessageAttributes.entry.1.Name": "AWS.SNS.SMS.SenderID",
    "MessageAttributes.entry.1.Value.DataType": "String",
    "MessageAttributes.entry.1.Value.StringValue": "ACME",
    "MessageAttributes.entry.2.Name": "AWS.SNS.SMS.SMSType",
    "MessageAttributes.entry.2.Value.StringValue": "Transactional",
    "MessageAttributes.entry.3.Name": "AWS.MM.SMS.OriginationNumber",
    "MessageAttributes.entry.3.Value.StringValue": "+15555550100",
  });
});

test("temporary credentials: the session token is sent and signed", async () => {
  await execute(input, ctx({ connections: conn({ sessionToken: "fake-session-token" }) }));
  const req = fake.requests[0]!;
  expect(req.headers.get("x-amz-security-token")).toBe("fake-session-token");
  expect(req.headers.get("authorization")).toContain("SignedHeaders=content-type;host;x-amz-date;x-amz-security-token,");
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute(input, ctx({ stepStarts: 2 }));
  expect(out).toEqual({ status: "maybe_sent", provider: "sns", to: "+5511999990000", id: "run_1:sms" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute(input, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
});

describe("errors", () => {
  test("no accessKeyId, secretAccessKey or region: unauthorized, nothing sent", async () => {
    for (const missing of ["accessKeyId", "secretAccessKey", "region"]) {
      const c = conn();
      delete (c.sns as any)[missing];
      expect((await failure(execute(input, ctx({ connections: c })))).code).toBe("unauthorized");
    }
    expect(fake.requests).toHaveLength(0);
  });

  test("a number not in E.164: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ ...input, to: "11999990000" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong secret: SignatureDoesNotMatch is unauthorized, and the message does not carry the secret", async () => {
    const e = await failure(execute(input, ctx({ connections: conn({ secretAccessKey: "wrong-sns-secret" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("(SNS SignatureDoesNotMatch)");
    expect(e.message).not.toContain("wrong-sns-secret");
  });

  test("an unknown access key: unauthorized", async () => {
    expect((await failure(execute(input, ctx({ connections: conn({ accessKeyId: "AKIDOTHER" }) })))).code).toBe("unauthorized");
  });

  test("InvalidParameter from SNS: invalid_input, in SNS's words", async () => {
    const e = await failure(execute({ ...input, to: OPTED_OUT_NUMBER }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "Invalid parameter: PhoneNumber Reason: the number opted out (SNS InvalidParameter)" });
  });

  test("each SNS error code maps to its common code", async () => {
    const want: [number, string, string][] = [
      [403, "AuthorizationError", "forbidden"],
      [403, "AccessDenied", "forbidden"],
      [403, "ExpiredToken", "unauthorized"],
      [400, "Throttling", "rate_limited"],
      [400, "Throttled", "rate_limited"],
      [400, "KMSThrottling", "rate_limited"],
      [404, "NotFound", "not_found"],
      [400, "ValidationError", "invalid_input"],
      [400, "KMSDisabled", "provider_rejected"],
      [500, "InternalError", "upstream_unavailable"],
      [503, "ServiceUnavailable", "upstream_unavailable"],
    ];
    for (const [status, code, common] of want) {
      fake.failNext(status, code);
      expect([code, (await failure(execute(input, ctx()))).code]).toEqual([code, common]);
    }
  });

  test("a 429 without a body: rate_limited", async () => {
    fake.script({ path: "/", status: 429 });
    expect((await failure(execute(input, ctx()))).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: "/", status: 502 });
    const e = await failure(execute(input, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/", drop: true });
    expect((await failure(execute(input, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(input, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })))).code).toBe("upstream_unavailable");
  });

  test("a fetch that timed out: timeout, not retried (no idempotency key)", () => {
    expect((networkError(new DOMException("The operation timed out.", "TimeoutError")) as any).code).toBe("timeout");
    expect(contract.retryable).toEqual(["rate_limited", "upstream_unavailable"]);
  });
});
