// msgraph nodes against the fake Graph and token endpoint: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { APP_TOKEN, CLIENT_ID, CLIENT_SECRET, JOIN_URL, NO_PERMISSION_TOKEN, TENANT, USER, USER_TOKEN, startFakeGraph } from "../fake/server";
import eventContract from "../nodes/v1/msgraph/create-event/create-event.contract.json";
import createEvent from "../nodes/v1/msgraph/create-event/create-event";
import mailContract from "../nodes/v1/msgraph/send-mail/send-mail.contract.json";
import sendMail from "../nodes/v1/msgraph/send-mail/send-mail";
import { forgetTokens, limits } from "../nodes/v1/msgraph/lib/client";

const fake = startFakeGraph();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.sent.length = 0;
  fake.byTransaction.clear();
  forgetTokens();
});

const app = (over: Record<string, unknown> = {}) => ({ tenantId: TENANT, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, apiBase: fake.url, authBase: fake.url, ...over });
const ctx = (msgraph: Record<string, unknown> = app(), over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:book",
  attempt: 1,
  stepStarts: 1,
  connections: { msgraph },
  ...over,
});
const SECRETS = [CLIENT_SECRET, APP_TOKEN, USER_TOKEN];

async function failure(p: Promise<unknown>, contract: { errors: string[] }, extra: string[] = []) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const s of [...SECRETS, ...extra]) expect(String(e.message)).not.toContain(s);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

async function slowServer(run: (url: string) => Promise<void>) {
  const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
  const was = limits.timeoutMs;
  limits.timeoutMs = 100;
  try {
    await run(`http://127.0.0.1:${slow.port}`);
  } finally {
    limits.timeoutMs = was;
    slow.stop(true);
  }
}

const meeting = {
  user: USER,
  subject: "Kickoff",
  body: "<p>Agenda</p>",
  start: { dateTime: "2026-12-21T10:00:00", timeZone: "America/Sao_Paulo" },
  end: { dateTime: "2026-12-21T11:00:00", timeZone: "America/Sao_Paulo" },
  location: "Room 1",
  attendees: [{ email: "bia@contoso.com", name: "Bia" }],
  onlineMeeting: true,
  timeZone: "America/Sao_Paulo",
};

describe("token", () => {
  test("client credentials: one token request, then the token is reused", async () => {
    await createEvent(meeting, ctx());
    await createEvent(meeting, ctx(app(), { stepKey: "run_2:book" }));
    const minted = fake.requestsTo("/*/oauth2/v2.0/token", "POST");
    expect(minted).toHaveLength(1);
    expect(minted[0]!.path).toBe(`/${TENANT}/oauth2/v2.0/token`);
    expect(Object.fromEntries(new URLSearchParams(minted[0]!.body))).toEqual({
      grant_type: "client_credentials",
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      scope: "https://graph.microsoft.com/.default",
    });
    for (const r of fake.requestsTo("/v1.0/users/*/events")) expect(r.headers.get("authorization")).toBe(`Bearer ${APP_TOKEN}`);
  });

  test("a wrong client secret: unauthorized, without the secret", async () => {
    const e = await failure(createEvent(meeting, ctx(app({ clientSecret: "wrong~secret~value" }))), eventContract, ["wrong~secret~value"]);
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("AADSTS7000215");
  });

  test("an unknown tenant: unauthorized", async () => {
    expect((await failure(createEvent(meeting, ctx(app({ tenantId: "nope.onmicrosoft.com" }))), eventContract)).code).toBe("unauthorized");
  });

  test("no token and no client credentials: a configuration error, nothing sent", async () => {
    for (const c of [{}, { tenantId: TENANT, clientId: CLIENT_ID }]) {
      const e: any = await createEvent(meeting, ctx(c)).catch((e) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
    }
    expect(fake.requests).toHaveLength(0);
  });
});

describe("create-event", () => {
  test("creates the event with the stepKey as transactionId and Prefer outlook.timezone, and answers the Teams link", async () => {
    const out = await createEvent(meeting, ctx());
    expect(out).toEqual({
      status: "created",
      eventId: expect.stringMatching(/^AAMkAGI2TG93AAA\d+=$/),
      iCalUId: expect.stringMatching(/^040000008200E00074C5B7101A82E008/),
      webLink: expect.stringContaining("outlook.office365.com"),
      start: { dateTime: "2026-12-21T10:00:00.0000000", timeZone: "America/Sao_Paulo" },
      end: { dateTime: "2026-12-21T11:00:00.0000000", timeZone: "America/Sao_Paulo" },
      onlineMeetingUrl: JOIN_URL,
    });
    fitsContract(out, eventContract);
    const [r] = fake.requestsTo("/v1.0/users/*/events", "POST");
    expect(r!.path).toBe("/v1.0/users/ana%40contoso.com/events");
    expect(r!.headers.get("prefer")).toBe('outlook.timezone="America/Sao_Paulo"');
    expect(r!.body).toEqual({
      subject: "Kickoff",
      body: { contentType: "html", content: "<p>Agenda</p>" },
      start: meeting.start,
      end: meeting.end,
      location: { displayName: "Room 1" },
      attendees: [{ emailAddress: { address: "bia@contoso.com", name: "Bia" }, type: "required" }],
      isOnlineMeeting: true,
      onlineMeetingProvider: "teamsForBusiness",
      transactionId: "run_1:book",
    });
  });

  test("the same step again: the same transactionId, so Graph answers the first event", async () => {
    const first = await createEvent(meeting, ctx());
    const again = await createEvent(meeting, ctx(app(), { attempt: 2, stepStarts: 2 }));
    expect(again).toEqual(first);
    expect(fake.byTransaction.size).toBe(1);
  });

  test("a delegated accessToken without user: /me/events", async () => {
    const { user, ...mine } = meeting;
    await createEvent(mine, ctx({ accessToken: USER_TOKEN, apiBase: fake.url }));
    expect(fake.requests.map((r) => r.path)).toEqual(["/v1.0/me/events"]);
    expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${USER_TOKEN}`);
  });

  describe("errors", () => {
    test("no user with client credentials: invalid_input before calling", async () => {
      const { user, ...mine } = meeting;
      expect((await failure(createEvent(mine, ctx()), eventContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });

    test("a timeZone with a quote: invalid_input before calling", async () => {
      expect((await failure(createEvent({ ...meeting, timeZone: 'UTC", x' }, ctx()), eventContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });

    test("Graph's 400: invalid_input with Graph's code", async () => {
      fake.script({ path: "/v1.0/users/*/events", status: 400, body: { error: { code: "ErrorPropertyValidationFailure", message: "At least one property failed validation." } } });
      const e = await failure(createEvent(meeting, ctx()), eventContract);
      expect(e).toMatchObject({ code: "invalid_input", message: "At least one property failed validation. (ErrorPropertyValidationFailure)" });
    });

    test("a token Graph does not take: unauthorized", async () => {
      expect((await failure(createEvent(meeting, ctx({ accessToken: "bad.token", apiBase: fake.url })), eventContract, ["bad.token"])).code).toBe("unauthorized");
    });

    test("no permission: forbidden", async () => {
      expect((await failure(createEvent(meeting, ctx({ accessToken: NO_PERMISSION_TOKEN, apiBase: fake.url })), eventContract, [NO_PERMISSION_TOKEN])).code).toBe("forbidden");
    });

    test("an unknown user: not_found", async () => {
      expect((await failure(createEvent({ ...meeting, user: "zé@contoso.com" }, ctx()), eventContract)).code).toBe("not_found");
    });

    test("409: conflict", async () => {
      fake.script({ path: "/v1.0/users/*/events", status: 409, body: { error: { code: "ErrorIrresolvableConflict", message: "The send or update operation could not be performed." } } });
      expect((await failure(createEvent(meeting, ctx()), eventContract)).code).toBe("conflict");
    });

    test("ErrorQuotaExceeded: quota_exceeded", async () => {
      fake.script({ path: "/v1.0/users/*/events", status: 403, body: { error: { code: "ErrorQuotaExceeded", message: "The mailbox has exceeded its quota." } } });
      expect((await failure(createEvent(meeting, ctx()), eventContract)).code).toBe("quota_exceeded");
    });

    test("429: rate_limited, with Retry-After", async () => {
      fake.script({ path: "/v1.0/users/*/events", status: 429, body: { error: { code: "TooManyRequests", message: "Too many requests." } } });
      const e = await failure(createEvent(meeting, ctx()), eventContract);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
    });

    test("a 5xx: upstream_unavailable, the event may have been created", async () => {
      fake.script({ path: "/v1.0/users/*/events", status: 503 });
      const e = await failure(createEvent(meeting, ctx()), eventContract);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("may have been created");
    });

    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: "/v1.0/users/*/events", drop: true });
      expect((await failure(createEvent(meeting, ctx()), eventContract)).code).toBe("upstream_unavailable");
    });

    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(createEvent(meeting, ctx(app({ apiBase: "http://127.0.0.1:1", authBase: "http://127.0.0.1:1" }))), eventContract)).code).toBe(
        "upstream_unavailable",
      );
    });

    test("no answer in time: timeout", async () => {
      await slowServer(async (url) => {
        expect((await failure(createEvent(meeting, ctx({ accessToken: USER_TOKEN, apiBase: url })), eventContract)).code).toBe("timeout");
      });
    });
  });
});

describe("send-mail", () => {
  const mail = {
    from: `Ana <${USER}>`,
    to: ["Bia <bia@example.com>", "caio@example.com"],
    cc: ["dani@example.com"],
    subject: "Hello",
    html: "<p>Hi</p>",
    text: "Hi",
    replyTo: "support@contoso.com",
    attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }],
    tags: ["welcome"],
  };

  test("sends from the mailbox in from, with the node's id in X-Blok-Message-Id, and answers it", async () => {
    const out = await sendMail(mail, ctx());
    expect(out).toEqual({ id: "run_1:book", provider: "msgraph", status: "sent" });
    fitsContract(out, mailContract);
    const [r] = fake.requestsTo("/v1.0/users/*/sendMail", "POST");
    expect(r!.path).toBe("/v1.0/users/ana%40contoso.com/sendMail");
    expect(r!.body).toEqual({
      message: {
        subject: "Hello",
        body: { contentType: "HTML", content: "<p>Hi</p>" },
        toRecipients: [{ emailAddress: { address: "bia@example.com", name: "Bia" } }, { emailAddress: { address: "caio@example.com" } }],
        ccRecipients: [{ emailAddress: { address: "dani@example.com" } }],
        replyTo: [{ emailAddress: { address: "support@contoso.com" } }],
        categories: ["welcome"],
        attachments: [{ "@odata.type": "#microsoft.graph.fileAttachment", name: "a.txt", contentType: "text/plain", contentBytes: "aGk=" }],
        internetMessageHeaders: [{ name: "X-Blok-Message-Id", value: "run_1:book" }],
      },
      saveToSentItems: true,
    });
    expect(fake.sent).toHaveLength(1);
  });

  test("text only: a Text body", async () => {
    await sendMail({ from: USER, to: ["bia@example.com"], subject: "Hi", text: "plain" }, ctx());
    expect(fake.sent[0].message.body).toEqual({ contentType: "Text", content: "plain" });
  });

  test("a step that started before sends nothing and answers maybe_sent", async () => {
    const out = await sendMail(mail, ctx(app(), { stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ id: "run_1:book", provider: "msgraph", status: "maybe_sent" });
    expect(fake.requests).toHaveLength(0);
  });

  test("outside a run: a UUID of its own as id", async () => {
    const out = await sendMail(mail, ctx(app(), { stepKey: null, stepStarts: null }));
    expect(out.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(out.status).toBe("sent");
  });

  test("no token and no client credentials: a configuration error, nothing sent", async () => {
    const e: any = await sendMail(mail, ctx({})).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("no html and no text, a bad address, attachments over the limit: invalid_input before calling", async () => {
      const { html, text, ...bare } = mail;
      expect((await failure(sendMail(bare, ctx()), mailContract)).code).toBe("invalid_input");
      expect((await failure(sendMail({ ...mail, to: ["not-an-address"] }, ctx()), mailContract)).code).toBe("invalid_input");
      const big = { filename: "big.bin", contentBase64: "A".repeat(2_100_000) };
      expect((await failure(sendMail({ ...mail, attachments: [big, big] }, ctx()), mailContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });

    test("Graph's 400: invalid_input", async () => {
      fake.script({ path: "/v1.0/users/*/sendMail", status: 400, body: { error: { code: "ErrorInvalidRecipients", message: "At least one recipient is not valid." } } });
      expect((await failure(sendMail(mail, ctx()), mailContract)).code).toBe("invalid_input");
    });

    test("a wrong secret: unauthorized; no permission: forbidden; an unknown mailbox: not_found", async () => {
      expect((await failure(sendMail(mail, ctx(app({ clientSecret: "nope~nope~nope" }))), mailContract, ["nope~nope~nope"])).code).toBe("unauthorized");
      expect((await failure(sendMail(mail, ctx({ accessToken: NO_PERMISSION_TOKEN, apiBase: fake.url })), mailContract, [NO_PERMISSION_TOKEN])).code).toBe("forbidden");
      expect((await failure(sendMail({ ...mail, from: "zé@contoso.com" }, ctx()), mailContract)).code).toBe("not_found");
    });

    test("ErrorExceededMessageLimit: quota_exceeded; 429: rate_limited", async () => {
      fake.script(
        { path: "/v1.0/users/*/sendMail", status: 403, body: { error: { code: "ErrorExceededMessageLimit", message: "Message limit exceeded." } } },
        { path: "/v1.0/users/*/sendMail", status: 429, body: { error: { code: "ApplicationThrottled", message: "Throttled." } } },
      );
      expect((await failure(sendMail(mail, ctx()), mailContract)).code).toBe("quota_exceeded");
      expect((await failure(sendMail(mail, ctx()), mailContract)).code).toBe("rate_limited");
    });

    test("a 5xx: upstream_unavailable, the email may have been sent", async () => {
      fake.script({ path: "/v1.0/users/*/sendMail", status: 500 });
      const e = await failure(sendMail(mail, ctx()), mailContract);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("may have been sent");
    });

    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(sendMail(mail, ctx({ accessToken: USER_TOKEN, apiBase: "http://127.0.0.1:1" })), mailContract)).code).toBe("upstream_unavailable");
    });

    test("no answer in time: timeout", async () => {
      await slowServer(async (url) => {
        expect((await failure(sendMail(mail, ctx({ accessToken: USER_TOKEN, apiBase: url })), mailContract)).code).toBe("timeout");
      });
    });
  });
});
