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
    expect(out).toEqual({ status: "sent", to: "ana@example.com", messageId: "sent-1", threadId: "sent-thread-1" });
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

  test.each(["to", "cc", "replyTo", "subject"])("a line break in %s is refused before anything is sent", async (field) => {
    const input: any = { to: "ana@example.com", subject: "Hi", text: "x", [field]: "ana@example.com\r\nBcc: everyone@example.com" };
    const e = await failure(send(input, ctx()), sendContract);
    expect(e.code).toBe("gmail_invalid_message");
    expect(fake.requests).toHaveLength(0);
  });

  test("neither text nor html: gmail_invalid_message, nothing sent", async () => {
    expect((await failure(send({ to: "ana@example.com", subject: "Hi" }, ctx()), sendContract)).code).toBe("gmail_invalid_message");
    expect(fake.requests).toHaveLength(0);
  });

  test("a step that started before sends nothing and answers maybe_sent", async () => {
    const out = await send({ to: "ana@example.com", subject: "Hi", text: "x" }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_sent", to: "ana@example.com" });
    fitsContract(out, sendContract);
    expect(fake.requests).toHaveLength(0);
  });

  test("outside a run (stepStarts null) it sends", async () => {
    expect((await send({ to: "ana@example.com", subject: "Hi", text: "x" }, ctx({ stepStarts: null, stepKey: null }))).status).toBe("sent");
  });

  test("an address Gmail cannot read: gmail_refused, in Gmail's words", async () => {
    const e = await failure(send({ to: "not-an-address", subject: "Hi", text: "x" }, ctx()), sendContract);
    expect(e).toMatchObject({ code: "gmail_refused", message: "Invalid To header" });
  });

  test("a 5xx says the message may have been sent", async () => {
    fake.script({ path: "/gmail/v1/users/me/messages/send", status: 503 });
    const e = await failure(send({ to: "ana@example.com", subject: "Hi", text: "x" }, ctx()), sendContract);
    expect(e.code).toBe("gmail_unreachable");
    expect(e.message).toContain("may have been sent");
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
  test("an expired token: gmail_unauthorized, and the message does not carry it", async () => {
    const e = await failure(run(withToken("ya29.expired-token")), contract, "ya29.expired-token");
    expect(e.code).toBe("gmail_unauthorized");
  });

  test("a token without the scope: gmail_refused", async () => {
    const e = await failure(run(withToken(NO_SCOPE_TOKEN)), contract, NO_SCOPE_TOKEN);
    expect(e).toMatchObject({ code: "gmail_refused", message: "Request had insufficient authentication scopes." });
  });

  test("a 404: gmail_not_found", async () => {
    fake.script({ path, status: 404, body: { error: { code: 404, message: "Requested entity was not found.", status: "NOT_FOUND" } } });
    expect((await failure(run(ctx()), contract)).code).toBe("gmail_not_found");
  });

  test("429: gmail_rate_limited", async () => {
    fake.script({ path, status: 429, body: { error: { code: 429, message: "User-rate limit exceeded.", errors: [{ reason: "rateLimitExceeded" }] } } });
    expect((await failure(run(ctx()), contract)).code).toBe("gmail_rate_limited");
  });

  test("403 rateLimitExceeded is a rate limit too, not a refusal", async () => {
    fake.script({ path, status: 403, body: { error: { code: 403, message: "User-rate limit exceeded.", errors: [{ domain: "usageLimits", reason: "rateLimitExceeded" }] } } });
    expect((await failure(run(ctx()), contract)).code).toBe("gmail_rate_limited");
  });

  test("a 5xx: gmail_unreachable", async () => {
    fake.script({ path, status: 500 });
    expect((await failure(run(ctx()), contract)).code).toBe("gmail_unreachable");
  });

  test("a dropped connection: gmail_unreachable", async () => {
    fake.script({ path, drop: true, times: 2 });
    expect((await failure(run(ctx()), contract)).code).toBe("gmail_unreachable");
  });

  test("nothing listening: gmail_unreachable", async () => {
    expect((await failure(run(withToken(FAKE_TOKEN, "http://127.0.0.1:1")), contract)).code).toBe("gmail_unreachable");
  });

  test("no accessToken in the connection: a configuration error, nothing sent", async () => {
    const e: any = await run(ctx({ connections: { gmail: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
