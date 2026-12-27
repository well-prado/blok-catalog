// telegram/send-message@1 against the fake Bot API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_DATE, FAKE_TOKEN, UNKNOWN_CHAT, startFakeTelegram } from "../fake/server";
import contract from "../nodes/v1/telegram/send-message/send-message.contract.json";
import execute from "../nodes/v1/telegram/send-message/send-message";

const fake = startFakeTelegram();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:send",
  attempt: 1,
  stepStarts: 1,
  connections: { telegram: { token: FAKE_TOKEN, apiBase: fake.url } },
  ...over,
});

// The thrown error, checked for a declared code and for never carrying the token.
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("sends the message once, with the token only in the path, and answers its id", async () => {
  const out = await execute({ chatId: "42", text: "hi", parseMode: "HTML", disableNotification: true }, ctx());
  expect(out).toEqual({ status: "sent", chatId: "42", messageId: 1, date: FAKE_DATE });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({
    method: "POST",
    path: `/bot${FAKE_TOKEN}/sendMessage`,
    body: { chat_id: "42", text: "hi", parse_mode: "HTML", disable_notification: true },
  });
});

test("linkPreview false turns the preview of links off; true leaves Telegram's default", async () => {
  await execute({ chatId: "42", text: "https://example.com", linkPreview: false }, ctx());
  expect(fake.requests[0]!.body).toEqual({ chat_id: "42", text: "https://example.com", link_preview_options: { is_disabled: true } });
  await execute({ chatId: "42", text: "https://example.com", linkPreview: true }, ctx());
  expect(fake.requests[1]!.body).toEqual({ chat_id: "42", text: "https://example.com" });
});

test("an @channel answers the numeric chat id Telegram resolved", async () => {
  const out = await execute({ chatId: "@news", text: "hi" }, ctx());
  expect(out).toMatchObject({ status: "sent", chatId: "-1001" });
  expect(fake.requests[0]!.body).toEqual({ chat_id: "@news", text: "hi" });
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute({ chatId: "42", text: "hi" }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", chatId: "42" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute({ chatId: "42", text: "hi" }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
});

test("no token in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ chatId: "42", text: "hi" }, ctx({ connections: { telegram: {} } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined(); // not a business error: an unexpected 500
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("429: rate_limited, with Telegram's retry_after", async () => {
    fake.script({
      path: "/*/sendMessage",
      status: 429,
      body: { ok: false, error_code: 429, description: "Too Many Requests: retry after 7", parameters: { retry_after: 7 } },
    });
    const e = await failure(execute({ chatId: "42", text: "hi" }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 7");
    expect((e as { retryAfterMs?: number }).retryAfterMs).toBe(7000); // BLOK waits it before the next try (BLOK-262)
  });

  test("an unknown chat: not_found, in Telegram's words", async () => {
    const e = await failure(execute({ chatId: UNKNOWN_CHAT, text: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "not_found", message: "Bad Request: chat not found" });
  });

  test("a wrong token: unauthorized, and the message does not carry it", async () => {
    const wrong = { telegram: { token: "999:wrong-token", apiBase: fake.url } };
    const e = await failure(execute({ chatId: "42", text: "hi" }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "Unauthorized" });
    expect(e.message).not.toContain("wrong-token");
  });

  test("a 403 (the bot was blocked): forbidden", async () => {
    fake.script({ path: "/*/sendMessage", status: 403, body: { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" } });
    expect(await failure(execute({ chatId: "42", text: "hi" }, ctx()))).toMatchObject({ code: "forbidden", message: "Forbidden: bot was blocked by the user" });
  });

  test("another 400: invalid_input", async () => {
    fake.script({ path: "/*/sendMessage", status: 400, body: { ok: false, error_code: 400, description: "Bad Request: can't parse entities" } });
    expect((await failure(execute({ chatId: "42", text: "<b>", parseMode: "HTML" }, ctx()))).code).toBe("invalid_input");
  });

  test("a 409: conflict", async () => {
    fake.script({ path: "/*/sendMessage", status: 409, body: { ok: false, error_code: 409, description: "Conflict: terminated by other getUpdates request" } });
    expect((await failure(execute({ chatId: "42", text: "hi" }, ctx()))).code).toBe("conflict");
  });

  test("blank text: invalid_input before any request", async () => {
    expect((await failure(execute({ chatId: "42", text: "  " }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: "/*/sendMessage", status: 502 });
    const e = await failure(execute({ chatId: "42", text: "hi" }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/*/sendMessage", drop: true });
    expect((await failure(execute({ chatId: "42", text: "hi" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { telegram: { token: FAKE_TOKEN, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute({ chatId: "42", text: "hi" }, ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });
});

test("buttons and the message it answers go along; a button with neither url nor data is refused", async () => {
  await execute({ chatId: "42", text: "Pay?", replyToMessageId: 5, buttons: [[{ text: "Yes", data: "yes" }]] }, ctx());
  expect(fake.requests[0]!.body).toMatchObject({
    reply_parameters: { message_id: 5 },
    reply_markup: { inline_keyboard: [[{ text: "Yes", callback_data: "yes" }]] },
  });
  expect((await failure(execute({ chatId: "42", text: "Pay?", buttons: [[{ text: "Yes" }]] }, ctx()))).code).toBe("invalid_input");
});
