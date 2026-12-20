// discord/webhook-send@1 against the fake Execute Webhook: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  FAKE_TIMESTAMP,
  FAKE_WEBHOOK_CHANNEL,
  FAKE_WEBHOOK_ID,
  FAKE_WEBHOOK_TOKEN,
  startFakeDiscord,
} from "../fake/server";
import contract from "../nodes/v1/discord/webhook-send/webhook-send.contract.json";
import execute from "../nodes/v1/discord/webhook-send/webhook-send";

const fake = startFakeDiscord();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const HOOK_PATH = `/api/webhooks/${FAKE_WEBHOOK_ID}/${FAKE_WEBHOOK_TOKEN}`;
const hook = (url = `${fake.url}${HOOK_PATH}`) => ({ discord: { webhookUrl: url } });

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:notify",
  attempt: 1,
  stepStarts: 1,
  connections: hook(),
  ...over,
});

// The thrown error, checked for a declared code and for never carrying the webhook's token.
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_WEBHOOK_TOKEN);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("posts once with wait=true and answers the message id", async () => {
  const embeds = [{ title: "Deploy", description: "done" }];
  const out = await execute({ content: "hi", username: "Deployer", embeds }, ctx());
  expect(out).toEqual({
    status: "sent",
    messageId: expect.stringMatching(/^\d+$/),
    channelId: FAKE_WEBHOOK_CHANNEL,
    timestamp: FAKE_TIMESTAMP,
    id: out.messageId!,
    provider: "discord",
  });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: HOOK_PATH, body: { content: "hi", username: "Deployer", embeds } });
  expect(req.query.get("wait")).toBe("true");
});

test("a webhook URL with its own query (a thread) keeps it, and gains wait=true", async () => {
  await execute({ content: "hi" }, ctx({ connections: hook(`${fake.url}${HOOK_PATH}?thread_id=77`) }));
  expect(fake.requests[0]!.query.get("thread_id")).toBe("77");
  expect(fake.requests[0]!.query.get("wait")).toBe("true");
});

test("a step that started before posts nothing and answers maybe_sent", async () => {
  const out = await execute({ content: "hi" }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", id: "", provider: "discord" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("no webhookUrl, or one that is not a URL: a configuration error that does not carry it", async () => {
  for (const discord of [{}, { webhookUrl: `not a url ${FAKE_WEBHOOK_TOKEN}` }]) {
    const e: any = await execute({ content: "hi" }, ctx({ connections: { discord } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(String(e.message)).not.toContain(FAKE_WEBHOOK_TOKEN);
  }
  expect(fake.requests).toHaveLength(0);
});

test("chat/post@1's fields: text is the content, threadId the thread", async () => {
  const out = await execute({ text: "hi", threadId: "88" }, ctx());
  expect(out).toMatchObject({ status: "sent", provider: "discord" });
  expect(fake.requests[0]!.body).toMatchObject({ content: "hi" });
  expect(fake.requests[0]!.query.get("thread_id")).toBe("88");
});

test("fits chat/post@1", async () => {
  const iface = await Bun.file(new URL("../../../../interfaces/chat/post@1.json", import.meta.url)).json();
  expect(contract.implements).toBe("chat/post@1");
  for (const f of iface.input.required) expect(Object.keys(contract.input.properties)).toContain(f);
  for (const f of iface.output.required) expect(contract.output.required).toContain(f);
});

describe("errors", () => {
  test("an empty message: invalid_input before any request", async () => {
    expect((await failure(execute({}, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("Discord's own empty-message refusal (400): invalid_input, in its words", async () => {
    fake.script({ path: HOOK_PATH, status: 400, body: { message: "Cannot send an empty message", code: 50006 } });
    expect(await failure(execute({ content: "hi" }, ctx()))).toMatchObject({
      code: "invalid_input",
      message: "Cannot send an empty message (code 50006)",
    });
  });

  test("a deleted webhook (404 Unknown Webhook): not_found", async () => {
    const gone = hook(`${fake.url}/api/webhooks/1100000000000000999/${FAKE_WEBHOOK_TOKEN}`);
    expect((await failure(execute({ content: "hi" }, ctx({ connections: gone })))).code).toBe("not_found");
  });

  test("a wrong webhook token (401): unauthorized, and the message does not carry it", async () => {
    const e = await failure(
      execute({ content: "hi" }, ctx({ connections: hook(`${fake.url}/api/webhooks/${FAKE_WEBHOOK_ID}/wrong-hook-token`) })),
    );
    expect(e).toMatchObject({ code: "unauthorized", message: "Invalid Webhook Token (code 50027)" });
    expect(e.message).not.toContain("wrong-hook-token");
  });

  test("429: rate_limited, with Discord's retry_after", async () => {
    fake.script({
      path: HOOK_PATH,
      status: 429,
      body: { message: "You are being rate limited.", retry_after: 1.5, global: false },
    });
    const e = await failure(execute({ content: "hi" }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 1.5 s");
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: HOOK_PATH, status: 502 });
    const e = await failure(execute({ content: "hi" }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: HOOK_PATH, drop: true });
    expect((await failure(execute({ content: "hi" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, without the URL", async () => {
    const down = hook(`http://127.0.0.1:1${HOOK_PATH}`);
    expect((await failure(execute({ content: "hi" }, ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });
});
