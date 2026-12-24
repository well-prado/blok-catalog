// gmail nodes against the fake Gmail API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, NO_SCOPE_TOKEN, readMessage, startFakeGmail } from "../fake/server";
import listContract from "../nodes/v1/gmail/list-messages/list-messages.contract.json";
import listMessages from "../nodes/v1/gmail/list-messages/list-messages";
import sendContract from "../nodes/v1/gmail/send/send.contract.json";
import send from "../nodes/v1/gmail/send/send";

const fake = startFakeGmail();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:mail",
  attempt: 1,
  stepStarts: 1,
  connections: { gmail: { accessToken: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});
const withToken = (accessToken: string, apiBase = fake.url) => ctx({ connections: { gmail: { accessToken, apiBase } } });

async function failure(p: Promise<unknown>, contract: { errors: string[] }, token = FAKE_TOKEN) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(token);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

const sentRaw = () => readMessage(fake.requests[0]!.body.raw);

describe("send", () => {
  test("sends one RFC 2822 message, base64url in raw, and answers its ids", async () => {
    const out = await send(
      { to: "ana@example.com", subject: "Hello", text: "Hi Ana", cc: "bruno@example.com", replyTo: "support@example.com" },
      ctx(),
    );
    expect(out).toEqual({ status: "sent", to: "ana@example.com", messageId: "sent-1", threadId: "sent-thread-1", id: "sent-1", provider: "gmail" });
    fitsContract(out, sendContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/gmail/v1/users/me/messages/send" });
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
    expect(r.body.raw).toMatch(/^[A-Za-z0-9_-]+$/); // base64url: no +, / or padding
    expect(sentRaw()).toMatchObject({
      headers: { to: "ana@example.com", cc: "bruno@example.com", "reply-to": "support@example.com", subject: "Hello", "mime-version": "1.0" },
      parts: [{ type: "text/plain", text: "Hi Ana" }],
    });
  });

  test("text and html: one multipart/alternative message, plain first", async () => {
    await send({ to: "ana@example.com", subject: "Hi", text: "plain", html: "<p>rich</p>" }, ctx());
    const m = sentRaw();
    expect(m.headers["content-type"]).toMatch(/^multipart\/alternative; boundary=/);
    expect(m.parts).toEqual([{ type: "text/plain", text: "plain" }, { type: "text/html", text: "<p>rich</p>" }]);
  });

  test("html alone is a text/html message", async () => {
    await send({ to: "ana@example.com", subject: "Hi", html: "<b>x</b>" }, ctx());
    expect(sentRaw().parts).toEqual([{ type: "text/html", text: "<b>x</b>" }]);
  });

  test("a non-ASCII subject and body survive (RFC 2047 encoded word, base64 body)", async () => {
    await send({ to: "ana@example.com", subject: "Olá, João", text: "Até já ✓" }, ctx());
    const m = sentRaw();
    expect(m.headers.subject).toBe("Olá, João");
    expect(m.parts[0]!.text).toBe("Até já ✓");
  });

  test.each(["to", "cc", "bcc", "replyTo", "from", "subject"])("a line break in %s is refused before anything is sent", async (field) => {
    const input: any = { to: "ana@example.com", subject: "Hi", text: "x", [field]: "ana@example.com\r\nBcc: everyone@example.com" };
    const e = await failure(send(input, ctx()), sendContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("neither text nor html: invalid_input, nothing sent", async () => {
    expect((await failure(send({ to: "ana@example.com", subject: "Hi" }, ctx()), sendContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("email/send@1's shape: lists for to, cc and bcc, and a send-as From header", async () => {
    const out = await send(
      { to: ["ana@example.com", "bia@example.com"], cc: ["c@example.com"], bcc: ["b@example.com"], from: "Shop <shop@example.com>", subject: "Hi", text: "x" },
      ctx(),
    );
    expect(out).toMatchObject({ status: "sent", to: "ana@example.com, bia@example.com", id: "sent-1", provider: "gmail" });
    expect(sentRaw().headers).toMatchObject({ to: "ana@example.com, bia@example.com", cc: "c@example.com", bcc: "b@example.com", from: "Shop <shop@example.com>" });
  });

  test("a line break inside one list entry is refused too", async () => {
    const e = await failure(send({ to: ["ana@example.com", "x\r\nBcc: all@example.com"], subject: "Hi", text: "x" }, ctx()), sendContract);
    expect(e.code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("fits email/send@1", async () => {
    const iface = await Bun.file(new URL("../../../../interfaces/email/send@1.json", import.meta.url)).json();
    expect(sendContract.implements).toBe("email/send@1");
    for (const f of iface.input.required) expect(Object.keys(sendContract.input.properties)).toContain(f);
    for (const f of sendContract.input.required) expect(Object.keys(iface.input.properties)).toContain(f);
    for (const f of iface.output.required) expect(sendContract.output.required).toContain(f);
  });

  test("the daily sending limit (403 dailyLimitExceeded): quota_exceeded, not retried", async () => {
    fake.script({ path: "/gmail/v1/users/me/messages/send", status: 403, body: { error: { code: 403, message: "Daily Limit Exceeded", errors: [{ reason: "dailyLimitExceeded" }] } } });
    const e = await failure(send({ to: "ana@example.com", subject: "Hi", text: "x" }, ctx()), sendContract);
    expect(e.code).toBe("quota_exceeded");
    expect(sendContract.retryable).not.toContain("quota_exceeded");
  });

  test("a step that started before sends nothing and answers maybe_sent", async () => {
    const out = await send({ to: "ana@example.com", subject: "Hi", text: "x" }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_sent", to: "ana@example.com", id: "", provider: "gmail" });
    fitsContract(out, sendContract);
    expect(fake.requests).toHaveLength(0);
  });

  test("outside a run (stepStarts null) it sends", async () => {
    expect((await send({ to: "ana@example.com", subject: "Hi", text: "x" }, ctx({ stepStarts: null, stepKey: null }))).status).toBe("sent");
  });

  test("an address Gmail cannot read (400): invalid_input, in Gmail's words", async () => {
    const e = await failure(send({ to: "not-an-address", subject: "Hi", text: "x" }, ctx()), sendContract);
    expect(e).toMatchObject({ code: "invalid_input", message: "Invalid To header" });
  });

  test("a 5xx says the message may have been sent", async () => {
    fake.script({ path: "/gmail/v1/users/me/messages/send", status: 503 });
    const e = await failure(send({ to: "ana@example.com", subject: "Hi", text: "x" }, ctx()), sendContract);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("attachments go along in a multipart/mixed message", async () => {
    const attachments = [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }];
    await send({ to: "ana@example.com", subject: "x", text: "t", html: "<p>h</p>", attachments }, ctx());
    expect(sentRaw().parts.map((p) => p.type)).toEqual(["text/plain", "text/html", "text/plain"]);
    expect(sentRaw().parts[2]!.text).toBe("hi");
    expect(sentRaw().headers["content-type"]).toStartWith("multipart/mixed");
  });

  test("a filename with a quote or a line break is refused: invalid_input", async () => {
    const attachments = [{ filename: 'a"\r\nBcc: x', contentBase64: "aGk=" }];
    expect((await failure(send({ to: "ana@example.com", subject: "x", text: "t", attachments }, ctx()), sendContract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("list-messages", () => {
  test("lists the ids a search matches, newest first", async () => {
    const out = await listMessages({ query: "from:ana@example.com" }, ctx());
    expect(out).toEqual({ messages: [{ id: "msg-1", threadId: "thread-1" }, { id: "msg-3", threadId: "thread-3" }], resultSizeEstimate: 2 });
    fitsContract(out, listContract);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "GET", path: "/gmail/v1/users/me/messages" });
    expect(r.query.get("q")).toBe("from:ana@example.com");
  });

  test("pages: maxResults and the nextPageToken Gmail gives, passed back as pageToken", async () => {
    const first = await listMessages({ maxResults: 2 }, ctx());
    expect(first.messages.map((m) => m.id)).toEqual(["msg-1", "msg-2"]);
    expect(first.nextPageToken).toBe("2");
    const second = await listMessages({ maxResults: 2, pageToken: first.nextPageToken }, ctx());
    expect(second).toEqual({ messages: [{ id: "msg-3", threadId: "thread-3" }], resultSizeEstimate: 3 });
    expect(fake.requests[1]!.query.get("maxResults")).toBe("2");
    expect(fake.requests[1]!.query.get("pageToken")).toBe("2");
  });

  test("nothing matches: an empty list (Gmail omits messages)", async () => {
    expect(await listMessages({ query: "subject:nothing-like-this" }, ctx())).toEqual({ messages: [], resultSizeEstimate: 0 });
  });
});

// The failures every node maps the same way: the fake answers 401 and 403 by itself; a test scripts the rest.
const nodes = [
  { name: "send", contract: sendContract, path: "/gmail/v1/users/me/messages/send", run: (c: any) => send({ to: "ana@example.com", subject: "Hi", text: "x" }, c) },
  { name: "list-messages", contract: listContract, path: "/gmail/v1/users/me/messages", run: (c: any) => listMessages({}, c) },
];

describe.each(nodes)("$name errors", ({ contract, path, run }) => {
  test("an expired token: unauthorized, and the message does not carry it", async () => {
    const e = await failure(run(withToken("ya29.expired-token")), contract, "ya29.expired-token");
    expect(e.code).toBe("unauthorized");
  });

  test("a token without the scope (403): forbidden", async () => {
    const e = await failure(run(withToken(NO_SCOPE_TOKEN)), contract, NO_SCOPE_TOKEN);
    expect(e).toMatchObject({ code: "forbidden", message: "Request had insufficient authentication scopes." });
  });

  test("a 404: not_found", async () => {
    fake.script({ path, status: 404, body: { error: { code: 404, message: "Requested entity was not found.", status: "NOT_FOUND" } } });
    expect((await failure(run(ctx()), contract)).code).toBe("not_found");
  });

  test("429: rate_limited", async () => {
    fake.script({ path, status: 429, body: { error: { code: 429, message: "User-rate limit exceeded.", errors: [{ reason: "rateLimitExceeded" }] } } });
    expect((await failure(run(ctx()), contract)).code).toBe("rate_limited");
  });

  test("403 rateLimitExceeded is a rate limit too, not a refusal", async () => {
    fake.script({ path, status: 403, body: { error: { code: 403, message: "User-rate limit exceeded.", errors: [{ domain: "usageLimits", reason: "rateLimitExceeded" }] } } });
    expect((await failure(run(ctx()), contract)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path, status: 500 });
    expect((await failure(run(ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 2 });
    expect((await failure(run(ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(run(withToken(FAKE_TOKEN, "http://127.0.0.1:1")), contract)).code).toBe("upstream_unavailable");
  });

  test("no accessToken in the connection: a configuration error, nothing sent", async () => {
    const e: any = await run(ctx({ connections: { gmail: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
