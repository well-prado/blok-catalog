// resend/send-email@1 against the fake Resend API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_API_KEY, startFakeResend } from "../fake/server";
import contract from "../nodes/v1/resend/send-email/send-email.contract.json";
import execute from "../nodes/v1/resend/send-email/send-email";

const fake = startFakeResend();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:welcome",
  attempt: 1,
  stepStarts: 1,
  connections: { resend: { apiKey: FAKE_API_KEY, apiBase: fake.url } },
  ...over,
});
const email = { from: "App <hello@example.com>", to: "ana@example.com", subject: "Welcome", text: "Hi Ana" };

// The thrown error, checked for a declared code and for never carrying the API key.
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_API_KEY);
  return e as Error & { code: string };
}

test("sends once, with the key as a bearer token and the step key as Idempotency-Key", async () => {
  const out = await execute({ ...email, html: "<p>Hi Ana</p>", replyTo: "help@example.com" }, ctx());
  expect(out).toEqual({ id: "fake-email-1", provider: "resend" });
  expect(Object.keys(out)).toEqual(Object.keys(contract.output.properties));
  expect(fake.requests).toHaveLength(1);
  const [req] = fake.requests;
  expect(req).toMatchObject({
    method: "POST",
    path: "/emails",
    body: { ...email, html: "<p>Hi Ana</p>", reply_to: "help@example.com" },
  });
  expect(req!.headers.get("authorization")).toBe(`Bearer ${FAKE_API_KEY}`);
  expect(req!.headers.get("idempotency-key")).toBe("run_1:welcome");
});

test("a replayed step answers the first send's id, and no second email goes out", async () => {
  const first = await execute(email, ctx());
  const again = await execute(email, ctx({ attempt: 2, stepStarts: 2 }));
  expect(again).toEqual(first);
  expect(fake.requests).toHaveLength(2);
  expect(fake.sent).toHaveLength(1);
});

test("many recipients, cc and bcc", async () => {
  await execute({ ...email, to: ["ana@example.com", "bia@example.com"], cc: ["c@example.com"], bcc: ["b@example.com"] }, ctx());
  expect(fake.sent[0]).toMatchObject({ to: ["ana@example.com", "bia@example.com"], cc: ["c@example.com"], bcc: ["b@example.com"] });
});

test("fits email/send@1: an interface caller's fields are all taken", async () => {
  const iface = await Bun.file(new URL("../../../../interfaces/email/send@1.json", import.meta.url)).json();
  expect(contract.implements).toBe("email/send@1");
  for (const f of iface.input.required) expect(Object.keys(contract.input.properties)).toContain(f);
  for (const f of iface.output.required) expect(contract.output.required).toContain(f);
});

test("neither html nor text: invalid_input, nothing sent", async () => {
  const { text, ...bare } = email;
  expect((await failure(execute(bare, ctx()))).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepKey null) it sends without an Idempotency-Key", async () => {
  expect(await execute(email, ctx({ stepKey: null, stepStarts: null }))).toEqual({ id: "fake-email-1", provider: "resend" });
  expect(fake.requests[0]!.headers.has("idempotency-key")).toBe(false);
});

test("no apiKey in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute(email, ctx({ connections: { resend: { apiBase: fake.url } } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined(); // not a business error: an unexpected 500
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("429: rate_limited, in Resend's words", async () => {
    fake.script({
      path: "/emails",
      status: 429,
      body: { statusCode: 429, name: "rate_limit_exceeded", message: "Too many requests. You can only make 2 requests per second." },
    });
    const e = await failure(execute(email, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("Too many requests");
  });

  test("an invalid sender (422): invalid_input, in Resend's words", async () => {
    const e = await failure(execute({ ...email, from: "not-an-address" }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "validation_error: Invalid `from` field." });
  });

  test("a wrong key as Resend answers it today (400 validation_error): unauthorized", async () => {
    fake.script({ path: "/emails", status: 400, body: { statusCode: 400, message: "API key is invalid", name: "validation_error" } });
    expect((await failure(execute(email, ctx()))).code).toBe("unauthorized");
  });

  test("a wrong key (403 invalid_api_key): unauthorized, and the message does not carry it", async () => {
    const wrong = { resend: { apiKey: "re_wrong_key_123", apiBase: fake.url } };
    const e = await failure(execute(email, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "invalid_api_key: API key is invalid" });
    expect(e.message).not.toContain("re_wrong_key_123");
  });

  test("the same step key with another email: conflict (409)", async () => {
    await execute(email, ctx());
    const e = await failure(execute({ ...email, subject: "Changed" }, ctx({ stepStarts: 2 })));
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("invalid_idempotent_request");
  });

  test("no key at all (401): unauthorized", async () => {
    fake.script({ path: "/emails", status: 401, body: { statusCode: 401, name: "missing_api_key", message: "Missing API key in the authorization header." } });
    expect((await failure(execute(email, ctx()))).code).toBe("unauthorized");
  });

  test("an unverified domain (403 validation_error): forbidden", async () => {
    fake.script({ path: "/emails", status: 403, body: { statusCode: 403, name: "validation_error", message: "The example.com domain is not verified." } });
    expect((await failure(execute(email, ctx()))).code).toBe("forbidden");
  });

  test("the daily quota spent: quota_exceeded, not retried", async () => {
    fake.script({ path: "/emails", status: 429, body: { statusCode: 429, name: "daily_quota_exceeded", message: "You have reached your daily email sending quota." } });
    const e = await failure(execute(email, ctx()));
    expect(e.code).toBe("quota_exceeded");
    expect(contract.retryable).not.toContain("quota_exceeded");
  });

  test("a 5xx: upstream_unavailable, safe to retry", async () => {
    fake.script({ path: "/emails", status: 500, body: { statusCode: 500, name: "application_error", message: "boom" } });
    const e = await failure(execute(email, ctx()));
    expect(e.code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/emails", drop: true, times: 2 }); // times 2: Bun's fetch may resend once on a reused connection
    expect((await failure(execute(email, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { resend: { apiKey: FAKE_API_KEY, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute(email, ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });
});

test("headers of its own, a file and an image inside the html", async () => {
  await execute({ ...email, headers: { "X-Order": "7" }, attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }, { filename: "logo.png", contentBase64: "iVBORw==", contentType: "image/png", contentId: "logo" }] }, ctx());
  expect(fake.requests[0]!.body).toMatchObject({
    headers: { "X-Order": "7" },
    attachments: [{ filename: "a.txt", content: "aGk=", content_type: "text/plain" }, { filename: "logo.png", content: "iVBORw==", content_type: "image/png", content_id: "logo" }],
  });
});
