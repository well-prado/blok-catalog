// crisp/send-message@1 against the fake Crisp: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_IDENTIFIER, FAKE_KEY, SESSION, WEBSITE, startFakeCrisp } from "../fake/server";
import contract from "../nodes/v1/crisp/send-message/send-message.contract.json";
import execute from "../nodes/v1/crisp/send-message/send-message";
import { failure, fits } from "./contract";

const fake = startFakeCrisp();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ crisp: { identifier: FAKE_IDENTIFIER, key: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:reply", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const msg = { websiteId: WEBSITE, sessionId: SESSION, text: "Your order shipped today." };
const PATH = "/v1/website/*/conversation/*/message";
const fails = (p: Promise<unknown>) => failure(p, contract, FAKE_KEY, btoa(`${FAKE_IDENTIFIER}:${FAKE_KEY}`));

test("sends the message once, with Basic identifier:key and X-Crisp-Tier plugin", async () => {
  const out = await execute({ ...msg, nickname: "Ana (Support)" }, ctx());
  expect(out).toEqual({ status: "sent", sessionId: SESSION, fingerprint: 163408442286218 });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: `/v1/website/${WEBSITE}/conversation/${SESSION}/message` });
  expect(r.headers.get("authorization")).toBe(`Basic ${btoa(`${FAKE_IDENTIFIER}:${FAKE_KEY}`)}`);
  expect(r.headers.get("x-crisp-tier")).toBe("plugin");
  expect(r.body).toEqual({ type: "text", from: "operator", origin: "chat", content: msg.text, user: { nickname: "Ana (Support)" } });
});

test("a private note from the operator", async () => {
  await execute({ ...msg, type: "note" }, ctx());
  expect(fake.requests[0]!.body).toMatchObject({ type: "note", from: "operator" });
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute(msg, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", sessionId: SESSION });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute(msg, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
});

test("no key: a configuration error, nothing sent", async () => {
  const e: any = await execute(msg, ctx({ connections: { crisp: { identifier: FAKE_IDENTIFIER, apiBase: fake.url } } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a session id that is not session_<uuid>: invalid_input before any call", async () => {
    expect((await fails(execute({ ...msg, sessionId: "abc" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a 400 from Crisp: invalid_input with its reason", async () => {
    fake.script({ path: PATH, status: 400, body: { error: true, reason: "invalid_data", data: {} } });
    expect(await fails(execute(msg, ctx()))).toMatchObject({ code: "invalid_input", message: "invalid_data" });
  });

  test("a wrong key: unauthorized, and the message carries no key", async () => {
    const e = await fails(execute(msg, ctx({ connections: conn({ key: "wrong-crisp-key" }) })));
    expect(e).toMatchObject({ code: "unauthorized", message: "invalid_session" });
    expect(e.message).not.toContain("wrong-crisp-key");
  });

  test("another tier than the token's: forbidden", async () => {
    expect((await fails(execute(msg, ctx({ connections: conn({ tier: "user" }) })))).code).toBe("forbidden");
  });

  test("an unknown session: not_found", async () => {
    const e = await fails(execute({ ...msg, sessionId: "session_00000000-0000-0000-0000-000000000000" }, ctx()));
    expect(e).toMatchObject({ code: "not_found", message: "session_not_found" });
  });

  test("402: quota_exceeded", async () => {
    fake.script({ path: PATH, status: 402, body: { error: true, reason: "subscription_upgrade_required", data: {} } });
    expect((await fails(execute(msg, ctx()))).code).toBe("quota_exceeded");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: PATH, status: 429, body: { error: true, reason: "rate_limited", data: {} } });
    const e = await fails(execute(msg, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: PATH, status: 503 });
    const e = await fails(execute(msg, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true });
    expect((await fails(execute(msg, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, nothing was sent", async () => {
    const e = await fails(execute(msg, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("nothing was sent");
  });
});
