// sendgrid/send-email@1 against the fake SendGrid: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, UNVERIFIED_FROM, startFakeSendGrid } from "../fake/server";
import contract from "../nodes/v1/sendgrid/send-email/send-email.contract.json";
import execute from "../nodes/v1/sendgrid/send-email/send-email";

const fake = startFakeSendGrid();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ sendgrid: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:send", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const mail = { to: ["ana@example.com"], from: "App <hello@example.com>", subject: "Hi", text: "Hello" };

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("sends once with the key as a bearer and every field in SendGrid's shape, and answers X-Message-Id", async () => {
  const out = await execute(
    {
      ...mail,
      to: ["ana@example.com", "\"Bob B\" <bob@example.com>"],
      html: "<p>Hello</p>",
      replyTo: "Help <help@example.com>",
      cc: ["c@example.com"],
      bcc: ["b@example.com"],
      attachments: [{ filename: "a.txt", contentBase64: "aGk=" }],
      tags: { flow: "welcome" },
    },
    ctx(),
  );
  expect(out).toEqual({ status: "sent", id: "fakeSgMsg0001", provider: "sendgrid" });
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
  expect(r.body).toEqual({
    personalizations: [
      {
        to: [{ email: "ana@example.com" }, { email: "bob@example.com", name: "Bob B" }],
        cc: [{ email: "c@example.com" }],
        bcc: [{ email: "b@example.com" }],
      },
    ],
    from: { email: "hello@example.com", name: "App" },
    reply_to: { email: "help@example.com", name: "Help" },
    subject: "Hi",
    content: [
      { type: "text/plain", value: "Hello" },
      { type: "text/html", value: "<p>Hello</p>" },
    ],
    attachments: [{ content: "aGk=", filename: "a.txt", type: "application/octet-stream", disposition: "attachment" }],
    custom_args: { flow: "welcome" },
  });
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  expect(await execute(mail, ctx({ stepStarts: 2, attempt: 2 }))).toEqual({ status: "maybe_sent", id: "", provider: "sendgrid" });
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect((await execute(mail, ctx({ stepStarts: null, stepKey: null }))).status).toBe("sent");
});

describe("errors", () => {
  test("no key in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute(mail, ctx({ connections: { sendgrid: {} } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong key: unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute(mail, ctx({ connections: conn({ apiKey: "wrong-key" }) })));
    expect(e).toMatchObject({ code: "unauthorized", message: "The provided authorization grant is invalid, expired, or revoked" });
    expect(e.message).not.toContain("wrong-key");
  });

  test("an unverified sender (403): forbidden, in SendGrid's words", async () => {
    const e = await failure(execute({ ...mail, from: UNVERIFIED_FROM }, ctx()));
    expect(e.code).toBe("forbidden");
    expect(e.message).toContain("from: The from address does not match a verified Sender Identity");
  });

  test("a 400: invalid_input, naming the field", async () => {
    fake.script({ path: "/v3/mail/send", status: 400, body: { errors: [{ message: "Does not contain a valid address.", field: "personalizations.0.to.0.email" }] } });
    expect(await failure(execute(mail, ctx()))).toMatchObject({ code: "invalid_input", message: "personalizations.0.to.0.email: Does not contain a valid address." });
  });

  test("Maximum credits exceeded: quota_exceeded", async () => {
    fake.script({ path: "/v3/mail/send", status: 401, body: { errors: [{ message: "Maximum credits exceeded", field: null }] } });
    expect((await failure(execute(mail, ctx()))).code).toBe("quota_exceeded");
  });

  test("429: rate_limited (retryable)", async () => {
    fake.script({ path: "/v3/mail/send", status: 429, body: { errors: [{ message: "too many requests" }] } });
    expect((await failure(execute(mail, ctx()))).code).toBe("rate_limited");
    expect(contract.retryable).toContain("rate_limited");
  });

  test("a 5xx or a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v3/mail/send", status: 502 }, { path: "/v3/mail/send", drop: true });
    expect((await failure(execute(mail, ctx()))).code).toBe("upstream_unavailable");
    expect((await failure(execute(mail, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(mail, ctx({ connections: conn({ apiBase: "http://127.0.0.1:9" }) })))).code).toBe("upstream_unavailable");
  });

  test("a storageKey attachment: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ ...mail, attachments: [{ filename: "a.pdf", storageKey: "docs/a.pdf" }] }, ctx()))).code).toBe("invalid_input");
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

test("headers of its own, an IP pool, a file and an image inside the html", async () => {
  await execute({ ...mail, ipPoolName: "alerts", headers: { "X-Order": "7" }, attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }, { filename: "logo.png", contentBase64: "iVBORw==", contentType: "image/png", contentId: "logo" }] }, ctx());
  expect(fake.requests[0]!.body).toMatchObject({
    headers: { "X-Order": "7" },
    ip_pool_name: "alerts",
    attachments: [{ filename: "a.txt", disposition: "attachment" }, { filename: "logo.png", type: "image/png", disposition: "inline", content_id: "logo" }],
  });
});
