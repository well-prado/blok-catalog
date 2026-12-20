// slack/send-message@1 against the fake Web API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_BOT_TOKEN, NAMED_CHANNEL_ID, UNKNOWN_CHANNEL, startFakeSlack } from "../fake/server";
import contract from "../nodes/v1/slack/send-message/send-message.contract.json";
import execute from "../nodes/v1/slack/send-message/send-message";

const fake = startFakeSlack();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:post",
  attempt: 1,
  stepStarts: 1,
  connections: { slack: { botToken: FAKE_BOT_TOKEN, apiBase: fake.url } },
  ...over,
});

// The thrown error, checked for a declared code and for never carrying the token.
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

const blocks = [{ type: "section", text: { type: "mrkdwn", text: "*hi*" } }];

test("posts once, with the token only in the Authorization header, and answers channel and ts", async () => {
  const out = await execute({ channel: "C0TEAM", text: "hi", blocks, threadTs: "1700000000.000001" }, ctx());
  expect(out).toEqual({ status: "sent", channel: "C0TEAM", ts: "1700000000.000001", id: "1700000000.000001", provider: "slack" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({
    method: "POST",
    path: "/chat.postMessage",
    body: { channel: "C0TEAM", text: "hi", blocks, thread_ts: "1700000000.000001" },
  });
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_BOT_TOKEN}`);
  expect(req.headers.get("content-type")).toContain("application/json");
});

test("a #name answers the channel id Slack resolved", async () => {
  const out = await execute({ channel: "#general", text: "hi" }, ctx());
  expect(out).toMatchObject({ status: "sent", channel: NAMED_CHANNEL_ID });
  expect(fake.requests[0]!.body).toEqual({ channel: "#general", text: "hi" });
});

test("a step that started before posts nothing and answers maybe_sent", async () => {
  const out = await execute({ channel: "C0TEAM", text: "hi" }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", channel: "C0TEAM", id: "", provider: "slack" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it posts", async () => {
  expect(await execute({ channel: "C0TEAM", text: "hi" }, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({
    status: "sent",
  });
});

test("no botToken in the connection: a configuration error, nothing posted", async () => {
  const e: any = await execute({ channel: "C0TEAM", text: "hi" }, ctx({ connections: { slack: {} } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined(); // not a business error: an unexpected 500
  expect(fake.requests).toHaveLength(0);
});

test("threadId (chat/post@1's name) posts in the thread", async () => {
  await execute({ channel: "C0TEAM", text: "hi", threadId: "1700000000.000009" }, ctx());
  expect(fake.requests[0]!.body).toMatchObject({ thread_ts: "1700000000.000009" });
});

test("fits chat/post@1", async () => {
  const iface = await Bun.file(new URL("../../../../interfaces/chat/post@1.json", import.meta.url)).json();
  expect(contract.implements).toBe("chat/post@1");
  for (const f of iface.input.required) expect(Object.keys(contract.input.properties)).toContain(f);
  for (const f of contract.input.required) expect(Object.keys(iface.input.properties)).toContain(f);
  for (const f of iface.output.required) expect(contract.output.required).toContain(f);
});

describe("errors", () => {
  const word = (error: string) => fake.script({ path: "/chat.postMessage", body: { ok: false, error } });
  const post = () => failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()));

  test("blank text: invalid_input before any request", async () => {
    expect((await failure(execute({ channel: "C0TEAM", text: " " }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("Slack's words map to the common codes", async () => {
    const table: [string, string][] = [
      ["msg_too_long", "invalid_input"],
      ["missing_scope", "forbidden"],
      ["not_in_channel", "forbidden"],
      ["is_archived", "conflict"],
      ["duplicate_message_not_found", "provider_rejected"],
      ["token_revoked", "unauthorized"],
    ];
    for (const [said, code] of table) {
      word(said);
      expect(await post()).toMatchObject({ code, message: said });
    }
  });

  test("429 with Retry-After: rate_limited, with the wait", async () => {
    fake.limitNext(30);
    const e = await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 30 s");
  });

  test("200 {ok: false, error: rate_limited} (a channel's own limit): rate_limited", async () => {
    fake.script({ path: "/chat.postMessage", body: { ok: false, error: "rate_limited" } });
    expect((await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()))).code).toBe("rate_limited");
  });

  test("an unknown channel: not_found, in Slack's words", async () => {
    const e = await failure(execute({ channel: UNKNOWN_CHANNEL, text: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "not_found", message: "channel_not_found" });
  });

  test("a wrong token: unauthorized, and the message does not carry it", async () => {
    const wrong = { slack: { botToken: "wrong-bot-token", apiBase: fake.url } };
    const e = await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "invalid_auth" });
    expect(e.message).not.toContain("wrong-bot-token");
  });

  test("{ok: false, error: internal_error}: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: "/chat.postMessage", body: { ok: false, error: "internal_error" } });
    const e = await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: "/chat.postMessage", status: 503 });
    const e = await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/chat.postMessage", drop: true });
    expect((await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { slack: { botToken: FAKE_BOT_TOKEN, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx({ connections: down })))).code).toBe(
      "upstream_unavailable",
    );
  });
});
