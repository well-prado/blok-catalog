// slack/update-message@1 against the fake Web API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_BOT_TOKEN, startFakeSlack } from "../fake/server";
import contract from "../nodes/v1/slack/update-message/update-message.contract.json";
import execute from "../nodes/v1/slack/update-message/update-message";

const fake = startFakeSlack();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:edit",
  attempt: 1,
  stepStarts: 1,
  connections: { slack: { botToken: FAKE_BOT_TOKEN, apiBase: fake.url } },
  ...over,
});

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_BOT_TOKEN);
  return e as Error & { code: string };
}

// A message the bot posted, straight on the fake: what the update changes.
async function posted() {
  const res = await fetch(`${fake.url}/chat.postMessage`, {
    method: "POST",
    headers: { authorization: `Bearer ${FAKE_BOT_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ channel: "C0TEAM", text: "deploying…" }),
  });
  const { ts } = (await res.json()) as { ts: string };
  fake.requests.length = 0;
  return ts;
}

test("updates the message, with the token only in the Authorization header", async () => {
  const ts = await posted();
  const blocks = [{ type: "section", text: { type: "mrkdwn", text: "*done*" } }];
  const out = await execute({ channel: "C0TEAM", ts, text: "deployed", blocks }, ctx());
  expect(out).toEqual({ channel: "C0TEAM", ts });
  expect(Object.keys(out).every((k) => k in contract.output.properties)).toBe(true);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({
    method: "POST",
    path: "/chat.update",
    body: { channel: "C0TEAM", ts, text: "deployed", blocks },
  });
  expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${FAKE_BOT_TOKEN}`);
});

test("a step that started before updates again: the same content twice changes nothing", async () => {
  const ts = await posted();
  await execute({ channel: "C0TEAM", ts, text: "deployed" }, ctx());
  const again = await execute({ channel: "C0TEAM", ts, text: "deployed" }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(again).toEqual({ channel: "C0TEAM", ts });
  expect(fake.requestsTo("/chat.update")).toHaveLength(2);
});

test("no botToken in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ channel: "C0TEAM", ts: "1.0", text: "x" }, ctx({ connections: { slack: {} } })).catch(
    (e) => e,
  );
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a message that is not there: not_found, in Slack's words", async () => {
    const e = await failure(execute({ channel: "C0TEAM", ts: "1700000000.999999", text: "x" }, ctx()));
    expect(e).toMatchObject({ code: "not_found", message: "message_not_found" });
  });

  test("429 with Retry-After: rate_limited, with the wait", async () => {
    fake.limitNext(5);
    const e = await failure(execute({ channel: "C0TEAM", ts: "1.0", text: "x" }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 5 s");
  });

  test("edit_window_closed: conflict", async () => {
    fake.script({ path: "/chat.update", body: { ok: false, error: "edit_window_closed" } });
    expect((await failure(execute({ channel: "C0TEAM", ts: "1.0", text: "x" }, ctx()))).code).toBe("conflict");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/chat.update", status: 500 });
    expect((await failure(execute({ channel: "C0TEAM", ts: "1.0", text: "x" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/chat.update", drop: true });
    expect((await failure(execute({ channel: "C0TEAM", ts: "1.0", text: "x" }, ctx()))).code).toBe("upstream_unavailable");
  });
});
