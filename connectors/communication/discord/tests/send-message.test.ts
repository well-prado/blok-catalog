// discord/send-message@1 against the fake Create Message: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_BOT_TOKEN, FAKE_TIMESTAMP, UNKNOWN_CHANNEL, startFakeDiscord } from "../fake/server";
import contract from "../nodes/v1/discord/send-message/send-message.contract.json";
import execute from "../nodes/v1/discord/send-message/send-message";

const fake = startFakeDiscord();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const CHANNEL = "1200000000000000042";
const MESSAGES = `/api/v10/channels/${CHANNEL}/messages`;

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:post",
  attempt: 1,
  stepStarts: 1,
  connections: { discord: { botToken: FAKE_BOT_TOKEN, apiBase: `${fake.url}/api/v10` } },
  ...over,
});

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_BOT_TOKEN);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("posts once, with the token only in the Authorization header, and answers the message id", async () => {
  const embeds = [{ title: "Deploy", description: "done" }];
  const out = await execute({ channelId: CHANNEL, content: "hi", embeds }, ctx());
  expect(out).toEqual({
    status: "sent",
    channelId: CHANNEL,
    messageId: expect.stringMatching(/^\d+$/),
    timestamp: FAKE_TIMESTAMP,
  });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({ method: "POST", path: MESSAGES, body: { content: "hi", embeds } });
  expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bot ${FAKE_BOT_TOKEN}`);
});

test("a channel id that is not a snowflake is refused before any request: never a path", async () => {
  expect((await failure(execute({ channelId: "1/../../users/@me", content: "hi" }, ctx()))).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("nothing to send (no content, no embeds): invalid_input before any request", async () => {
  expect((await failure(execute({ channelId: CHANNEL }, ctx()))).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("a step that started before posts nothing and answers maybe_sent", async () => {
  const out = await execute({ channelId: CHANNEL, content: "hi" }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", channelId: CHANNEL });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it posts", async () => {
  expect(await execute({ channelId: CHANNEL, content: "hi" }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({
    status: "sent",
  });
});

test("no botToken in the connection: a configuration error, nothing posted", async () => {
  const e: any = await execute({ channelId: CHANNEL, content: "hi" }, ctx({ connections: { discord: {} } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("an unknown channel (404): not_found, in Discord's words", async () => {
    const e = await failure(execute({ channelId: UNKNOWN_CHANNEL, content: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "not_found", message: "Unknown Channel (code 10003)" });
  });

  test("a wrong token (401): unauthorized, and the message does not carry it", async () => {
    const wrong = { discord: { botToken: "wrong-bot-token", apiBase: `${fake.url}/api/v10` } };
    const e = await failure(execute({ channelId: CHANNEL, content: "hi" }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "401: Unauthorized (code 0)" });
    expect(e.message).not.toContain("wrong-bot-token");
  });

  test("content over 2000 characters (400): invalid_input", async () => {
    const e = await failure(execute({ channelId: CHANNEL, content: "x".repeat(2001) }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "Invalid Form Body (code 50035)" });
  });

  test("a channel the bot may not post in (403): forbidden", async () => {
    fake.script({ path: "/api/v10/channels/*/messages", status: 403, body: { message: "Missing Permissions", code: 50013 } });
    expect(await failure(execute({ channelId: CHANNEL, content: "hi" }, ctx()))).toMatchObject({
      code: "forbidden",
      message: "Missing Permissions (code 50013)",
    });
  });

  test("429: rate_limited, with Discord's retry_after", async () => {
    fake.script({ path: MESSAGES, status: 429, body: { message: "You are being rate limited.", retry_after: 0.25, global: false } });
    const e = await failure(execute({ channelId: CHANNEL, content: "hi" }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 0.25 s");
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: MESSAGES, status: 500 });
    const e = await failure(execute({ channelId: CHANNEL, content: "hi" }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: MESSAGES, drop: true });
    expect((await failure(execute({ channelId: CHANNEL, content: "hi" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { discord: { botToken: FAKE_BOT_TOKEN, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute({ channelId: CHANNEL, content: "hi" }, ctx({ connections: down })))).code).toBe(
      "upstream_unavailable",
    );
  });
});
