// postmark/send-email@1 against the fake Postmark: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, INACTIVE_TO, UNSIGNED_FROM, startFakePostmark } from "../fake/server";
import contract from "../nodes/v1/postmark/send-email/send-email.contract.json";
import execute from "../nodes/v1/postmark/send-email/send-email";

const fake = startFakePostmark();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ postmark: { serverToken: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:send", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const mail = { to: ["ana@example.com"], from: "App <hello@example.com>", subject: "Hi", text: "Hello" };

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}

test("sends once with the token in its header and every field in Postmark's shape, and answers the MessageID", async () => {
  const out = await execute(
    {
      ...mail,
      to: ["ana@example.com", "Bob <bob@example.com>"],
      html: "<p>Hello</p>",
      replyTo: "help@example.com",
      cc: ["c@example.com"],
      bcc: ["b@example.com"],
      attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }],
      tags: { flow: "welcome" },
      messageStream: "outbound",
    },
    ctx(),
  );
  expect(out).toEqual({ status: "sent", id: "b7bc2f4a-e38e-4336-af7d-000000000001", provider: "postmark" });
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.headers.get("x-postmark-server-token")).toBe(FAKE_TOKEN);
  expect(r.body).toEqual({
    From: "App <hello@example.com>",
    To: "ana@example.com, Bob <bob@example.com>",
    Cc: "c@example.com",
    Bcc: "b@example.com",
    Subject: "Hi",
    HtmlBody: "<p>Hello</p>",
    TextBody: "Hello",
    ReplyTo: "help@example.com",
    Metadata: { flow: "welcome" },
    MessageStream: "outbound",
    Attachments: [{ Name: "a.txt", Content: "aGk=", ContentType: "text/plain" }],
  });
});

test("without messageStream the field is left out (the server's default transactional stream)", async () => {
  await execute(mail, ctx());
  expect(fake.requests[0]!.body).not.toHaveProperty("MessageStream");
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  expect(await execute(mail, ctx({ stepStarts: 3, attempt: 3 }))).toEqual({ status: "maybe_sent", id: "", provider: "postmark" });
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect((await execute(mail, ctx({ stepStarts: null, stepKey: null }))).status).toBe("sent");
});

describe("errors, by Postmark's ErrorCode", () => {
  test("no token in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute(mail, ctx({ connections: { postmark: {} } })))).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("10, a wrong token: unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute(mail, ctx({ connections: conn({ serverToken: "wrong-token" }) })));
    expect(e).toMatchObject({ code: "unauthorized", message: "10: The Server API token you provided is not valid." });
    expect(e.message).not.toContain("wrong-token");
  });

  test("300, an invalid request: invalid_input", async () => {
    fake.script({ path: "/email", status: 422, body: { ErrorCode: 300, Message: "Invalid email request. Error parsing 'To'." } });
    expect((await failure(execute(mail, ctx()))).code).toBe("invalid_input");
  });

  test("an unknown message stream: invalid_input", async () => {
    expect((await failure(execute({ ...mail, messageStream: "nope" }, ctx()))).code).toBe("invalid_input");
  });

  test("406, an inactive recipient: provider_rejected, in Postmark's words", async () => {
    const e = await failure(execute({ ...mail, to: [INACTIVE_TO] }, ctx()));
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toStartWith("406: You tried to send to recipient(s) that have been marked as inactive.");
  });

  test("400, a sender without a signature: provider_rejected", async () => {
    expect((await failure(execute({ ...mail, from: UNSIGNED_FROM }, ctx()))).code).toBe("provider_rejected");
  });

  test("405, out of credits: quota_exceeded", async () => {
    fake.script({ path: "/email", status: 422, body: { ErrorCode: 405, Message: "Not allowed to send: account ran out of credits." } });
    expect((await failure(execute(mail, ctx()))).code).toBe("quota_exceeded");
  });

  test("HTTP 403: forbidden", async () => {
    fake.script({ path: "/email", status: 403, body: { ErrorCode: 403, Message: "Forbidden" } });
    expect((await failure(execute(mail, ctx()))).code).toBe("forbidden");
  });

  test("429: rate_limited (retryable)", async () => {
    fake.script({ path: "/email", status: 429, body: { ErrorCode: 429, Message: "Rate limit exceeded" } });
    expect((await failure(execute(mail, ctx()))).code).toBe("rate_limited");
    expect(contract.retryable).toContain("rate_limited");
  });

  test("a 5xx or a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/email", status: 500, body: { ErrorCode: 500, Message: "Internal Server Error" } }, { path: "/email", drop: true });
    expect((await failure(execute(mail, ctx()))).code).toBe("upstream_unavailable");
    expect((await failure(execute(mail, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(mail, ctx({ connections: conn({ apiBase: "http://127.0.0.1:9" }) })))).code).toBe("upstream_unavailable");
  });

  test("a storageKey attachment: invalid_input, nothing sent", async () => {
    const e = await failure(execute({ ...mail, attachments: [{ filename: "a.pdf", storageKey: "docs/a.pdf" }] }, ctx()));
    expect(e.code).toBe("invalid_input");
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
  expect(fake.requests[0]!.body).toMatchObject({
    Headers: [{ Name: "X-Order", Value: "7" }],
    Attachments: [{ Name: "a.txt", ContentType: "text/plain" }, { Name: "logo.png", ContentType: "image/png", ContentID: "cid:logo" }],
  });
});
