// ses/send-email@1 against the fake SES v2: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY_ID, FAKE_REGION, FAKE_SECRET, SUPPRESSED_TO, UNVERIFIED_FROM, startFakeSes } from "../fake/server";
import contract from "../nodes/v1/ses/send-email/send-email.contract.json";
import execute from "../nodes/v1/ses/send-email/send-email";
import { sign } from "../nodes/v1/ses/lib/sigv4";

const fake = startFakeSes();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({
  ses: { accessKeyId: FAKE_KEY_ID, secretAccessKey: FAKE_SECRET, region: FAKE_REGION, apiBase: fake.url, ...over },
});
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:send", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const mail = { to: ["ana@example.com"], from: "App <hello@example.com>", subject: "Hi", text: "Hello" };

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_SECRET);
  return e as Error & { code: string };
}

describe("SigV4", () => {
  // AWS's published Signature V4 test suite (get-vanilla, get-vanilla-query-order-key-case).
  const creds = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" };
  const date = new Date("2015-08-30T12:36:00Z");
  const at = (url: string) => sign({ method: "GET", url, headers: {}, body: "", region: "us-east-1", service: "service", date }, creds);

  test("get-vanilla", () => {
    expect(at("https://example.amazonaws.com/").authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
    );
  });

  test("get-vanilla-query-order-key-case", () => {
    expect(at("https://example.amazonaws.com/?Param2=value2&Param1=value1").authorization).toEndWith(
      "Signature=b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500",
    );
  });

  test("a session token is signed and sent", () => {
    const h = sign({ method: "GET", url: "https://example.amazonaws.com/", headers: {}, body: "", region: "us-east-1", service: "service", date }, { ...creds, sessionToken: "tok" });
    expect(h["x-amz-security-token"]).toBe("tok");
    expect(h.authorization).toContain("SignedHeaders=host;x-amz-date;x-amz-security-token");
  });
});

test("sends once, signed, with every field in SES's shape, and answers the MessageId", async () => {
  const out = await execute(
    {
      ...mail,
      html: "<p>Hello</p>",
      replyTo: "help@example.com",
      cc: ["c@example.com"],
      bcc: ["b@example.com"],
      attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }],
      tags: { flow: "welcome" },
      configurationSetName: "main",
    },
    ctx(),
  );
  expect(out).toEqual({ status: "sent", id: "0100018c-fake-0001-000000", provider: "ses" });
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.headers.get("authorization")).toStartWith(`AWS4-HMAC-SHA256 Credential=${FAKE_KEY_ID}/`);
  expect(r.body).toEqual({
    FromEmailAddress: "App <hello@example.com>",
    Destination: { ToAddresses: ["ana@example.com"], CcAddresses: ["c@example.com"], BccAddresses: ["b@example.com"] },
    ReplyToAddresses: ["help@example.com"],
    Content: {
      Simple: {
        Subject: { Data: "Hi", Charset: "UTF-8" },
        Body: { Text: { Data: "Hello", Charset: "UTF-8" }, Html: { Data: "<p>Hello</p>", Charset: "UTF-8" } },
        Attachments: [{ FileName: "a.txt", RawContent: "aGk=", ContentType: "text/plain", ContentDisposition: "ATTACHMENT" }],
      },
    },
    EmailTags: [{ Name: "flow", Value: "welcome" }],
    ConfigurationSetName: "main",
  });
});

test("temporary credentials: the session token is signed and the fake accepts it", async () => {
  const out = await execute(mail, ctx({ connections: conn({ sessionToken: "session-tok" }) }));
  expect(out.status).toBe("sent");
  expect(fake.requests[0]!.headers.get("x-amz-security-token")).toBe("session-tok");
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute(mail, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", id: "", provider: "ses" });
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect((await execute(mail, ctx({ stepStarts: null, stepKey: null }))).status).toBe("sent");
});

describe("errors", () => {
  test("no keys in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute(mail, ctx({ connections: { ses: { region: "us-east-1" } } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("an unknown key id: unauthorized", async () => {
    const e = await failure(execute(mail, ctx({ connections: conn({ accessKeyId: "AKIDWRONG" }) })));
    expect(e).toMatchObject({ code: "unauthorized", message: "UnrecognizedClientException: The security token included in the request is invalid." });
  });

  test("a wrong secret: unauthorized (the signature does not match), and the message does not carry it", async () => {
    const e = await failure(execute(mail, ctx({ connections: conn({ secretAccessKey: "wrong-secret" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).toStartWith("InvalidSignatureException");
    expect(e.message).not.toContain("wrong-secret");
  });

  test("AccessDenied (403): forbidden", async () => {
    fake.script({ path: "/v2/email/outbound-emails", status: 403, body: { __type: "AccessDeniedException", message: "not authorized to perform ses:SendEmail" } });
    expect((await failure(execute(mail, ctx()))).code).toBe("forbidden");
  });

  test("an unverified sender: provider_rejected, in SES's words", async () => {
    const e = await failure(execute({ ...mail, from: UNVERIFIED_FROM }, ctx()));
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("Email address is not verified");
  });

  test("a suppressed recipient: provider_rejected", async () => {
    expect((await failure(execute({ ...mail, to: [SUPPRESSED_TO] }, ctx()))).code).toBe("provider_rejected");
  });

  test("a missing configuration set: not_found", async () => {
    expect((await failure(execute({ ...mail, configurationSetName: "missing" }, ctx()))).code).toBe("not_found");
  });

  test("BadRequestException: invalid_input", async () => {
    fake.script({ path: "/v2/email/outbound-emails", status: 400, body: { __type: "BadRequestException", message: "Illegal address" } });
    expect(await failure(execute(mail, ctx()))).toMatchObject({ code: "invalid_input", message: "BadRequestException: Illegal address" });
  });

  test("LimitExceededException: quota_exceeded", async () => {
    fake.script({ path: "/v2/email/outbound-emails", status: 400, body: { __type: "LimitExceededException", message: "Daily message quota exceeded." } });
    expect((await failure(execute(mail, ctx()))).code).toBe("quota_exceeded");
  });

  test("429 TooManyRequests: rate_limited (retryable)", async () => {
    fake.script({ path: "/v2/email/outbound-emails", status: 429, body: { __type: "TooManyRequestsException", message: "Maximum sending rate exceeded." } });
    expect((await failure(execute(mail, ctx()))).code).toBe("rate_limited");
    expect(contract.retryable).toContain("rate_limited");
  });

  test("a 5xx or a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v2/email/outbound-emails", status: 503 }, { path: "/v2/email/outbound-emails", drop: true });
    expect((await failure(execute(mail, ctx()))).code).toBe("upstream_unavailable");
    expect((await failure(execute(mail, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(mail, ctx({ connections: conn({ apiBase: "http://127.0.0.1:9" }) })))).code).toBe("upstream_unavailable");
  });

  test("a storageKey attachment: invalid_input, nothing sent", async () => {
    const e = await failure(execute({ ...mail, attachments: [{ filename: "a.pdf", storageKey: "docs/a.pdf" }] }, ctx()));
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("storageKey is not supported");
    expect(fake.requests).toHaveLength(0);
  });

  test("no body: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ to: ["a@example.com"], from: "x@example.com", subject: "s" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

test("no answer in time: timeout (not retryable: the e-mail may have gone out)", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new DOMException("The operation timed out.", "TimeoutError");
  }) as any;
  try {
    const e = await failure(execute(mail, ctx()));
    expect(e.code).toBe("timeout");
    expect(e.message).toContain("may have been sent");
    expect(contract.retryable).not.toContain("timeout");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("headers of its own, a file and an image inside the html", async () => {
  await execute({ ...mail, headers: { "X-Order": "7" }, attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }, { filename: "logo.png", contentBase64: "iVBORw==", contentType: "image/png", contentId: "logo" }] }, ctx());
  expect((fake.requests[0]!.body as any).Content.Simple).toMatchObject({
    Headers: [{ Name: "X-Order", Value: "7" }],
    Attachments: [{ FileName: "a.txt", ContentDisposition: "ATTACHMENT" }, { FileName: "logo.png", ContentDisposition: "INLINE", ContentId: "logo" }],
  });
});
