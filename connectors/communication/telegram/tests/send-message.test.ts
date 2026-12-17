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
  test("429: telegram_rate_limited, with Telegram's retry_after", async () => {
    fake.script({
      path: "/*/sendMessage",
      status: 429,
      body: { ok: false, error_code: 429, description: "Too Many Requests: retry after 7", parameters: { retry_after: 7 } },
    });
    const e = await failure(execute({ chatId: "42", text: "hi" }, ctx()));
    expect(e.code).toBe("telegram_rate_limited");
    expect(e.message).toContain("retry after 7");
  });

  test("an unknown chat: telegram_refused, in Telegram's words", async () => {
    const e = await failure(execute({ chatId: UNKNOWN_CHAT, text: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "telegram_refused", message: "Bad Request: chat not found" });
  });

  test("a wrong token: telegram_refused, and the message does not carry it", async () => {
    const wrong = { telegram: { token: "999:wrong-token", apiBase: fake.url } };
    const e = await failure(execute({ chatId: "42", text: "hi" }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "telegram_refused", message: "Unauthorized" });
    expect(e.message).not.toContain("wrong-token");
  });

  test("a 5xx: telegram_unreachable, the message may have been sent", async () => {
    fake.script({ path: "/*/sendMessage", status: 502 });
    const e = await failure(execute({ chatId: "42", text: "hi" }, ctx()));
    expect(e.code).toBe("telegram_unreachable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: telegram_unreachable", async () => {
    fake.script({ path: "/*/sendMessage", drop: true });
    expect((await failure(execute({ chatId: "42", text: "hi" }, ctx()))).code).toBe("telegram_unreachable");
  });

  test("nothing listening: telegram_unreachable", async () => {
    const down = { telegram: { token: FAKE_TOKEN, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute({ chatId: "42", text: "hi" }, ctx({ connections: down })))).code).toBe("telegram_unreachable");
  });
});
