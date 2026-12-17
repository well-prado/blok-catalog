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
  expect(out).toEqual({ status: "sent", channel: "C0TEAM", ts: "1700000000.000001" });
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
  expect(out).toEqual({ status: "maybe_sent", channel: "C0TEAM" });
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

describe("errors", () => {
  test("429 with Retry-After: slack_rate_limited, with the wait", async () => {
    fake.limitNext(30);
    const e = await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()));
    expect(e.code).toBe("slack_rate_limited");
    expect(e.message).toContain("retry after 30 s");
  });

  test("200 {ok: false, error: rate_limited} (a channel's own limit): slack_rate_limited", async () => {
    fake.script({ path: "/chat.postMessage", body: { ok: false, error: "rate_limited" } });
    expect((await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()))).code).toBe("slack_rate_limited");
  });

  test("an unknown channel: slack_refused, in Slack's words", async () => {
    const e = await failure(execute({ channel: UNKNOWN_CHANNEL, text: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "slack_refused", message: "channel_not_found" });
  });

  test("a wrong token: slack_refused, and the message does not carry it", async () => {
    const wrong = { slack: { botToken: "wrong-bot-token", apiBase: fake.url } };
    const e = await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "slack_refused", message: "invalid_auth" });
    expect(e.message).not.toContain("wrong-bot-token");
  });

  test("{ok: false, error: internal_error}: slack_unreachable, the message may have been sent", async () => {
    fake.script({ path: "/chat.postMessage", body: { ok: false, error: "internal_error" } });
    const e = await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()));
    expect(e.code).toBe("slack_unreachable");
    expect(e.message).toContain("may have been sent");
  });

  test("a 5xx: slack_unreachable, the message may have been sent", async () => {
    fake.script({ path: "/chat.postMessage", status: 503 });
    const e = await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()));
    expect(e.code).toBe("slack_unreachable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: slack_unreachable", async () => {
    fake.script({ path: "/chat.postMessage", drop: true });
    expect((await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx()))).code).toBe("slack_unreachable");
  });

  test("nothing listening: slack_unreachable", async () => {
    const down = { slack: { botToken: FAKE_BOT_TOKEN, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute({ channel: "C0TEAM", text: "hi" }, ctx({ connections: down })))).code).toBe(
      "slack_unreachable",
    );
  });
});
