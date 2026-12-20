// intercom/create-conversation@1 against the fake Intercom: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TIME, FAKE_TOKEN, KNOWN_CONTACT, startFakeIntercom } from "../fake/server";
import contract from "../nodes/v1/intercom/create-conversation/create-conversation.contract.json";
import execute from "../nodes/v1/intercom/create-conversation/create-conversation";
import { failure, fits } from "./contract";

const fake = startFakeIntercom();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ intercom: { accessToken: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:open", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const msg = { from: { type: "user" as const, id: KNOWN_CONTACT }, body: "My invoice is wrong." };
const fails = (p: Promise<unknown>) => failure(p, contract, FAKE_TOKEN);

test("starts the conversation once, with the token and the Intercom-Version header", async () => {
  const out = await execute({ ...msg, createdAt: 1_766_000_000 }, ctx());
  expect(out).toEqual({ status: "created", messageId: "403918300", conversationId: "403919300", createdAt: FAKE_TIME });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: "/conversations" });
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
  expect(r.headers.get("intercom-version")).toBe("2.11");
  expect(r.body).toEqual({ from: { type: "user", id: KNOWN_CONTACT }, body: msg.body, created_at: 1_766_000_000 });
});

test("the connection's apiVersion wins", async () => {
  await execute(msg, ctx({ connections: conn({ apiVersion: "2.13" }) }));
  expect(fake.requests[0]!.headers.get("intercom-version")).toBe("2.13");
});

test("a step that started before sends nothing and answers maybe_created", async () => {
  const out = await execute(msg, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_created" });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute(msg, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "created" });
});

test("no accessToken: a configuration error, nothing sent", async () => {
  const e: any = await execute(msg, ctx({ connections: { intercom: { apiBase: fake.url } } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("an empty body: invalid_input before any call", async () => {
    expect((await fails(execute({ ...msg, body: "" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a 400 from Intercom: invalid_input in its words", async () => {
    fake.script({ path: "/conversations", status: 400, body: { type: "error.list", errors: [{ code: "parameter_invalid", message: "from type is invalid" }] } });
    const e = await fails(execute(msg, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "parameter_invalid: from type is invalid" });
  });

  test("an unknown contact: not_found", async () => {
    const e = await fails(execute({ ...msg, from: { type: "user", id: "nobody" } }, ctx()));
    expect(e).toMatchObject({ code: "not_found", message: "not_found: User Not Found" });
  });

  test("a wrong token: unauthorized, and the message carries no token", async () => {
    const e = await fails(execute(msg, ctx({ connections: conn({ accessToken: "wrong-intercom-token" }) })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-intercom-token");
  });

  test("403: forbidden", async () => {
    fake.script({ path: "/conversations", status: 403, body: { type: "error.list", errors: [{ code: "api_plan_restricted", message: "Active subscription needed." }] } });
    expect((await fails(execute(msg, ctx()))).code).toBe("forbidden");
  });

  test("409: conflict", async () => {
    fake.script({ path: "/conversations", status: 409, body: { type: "error.list", errors: [{ code: "conflict", message: "A conversation is already being created" }] } });
    expect((await fails(execute(msg, ctx()))).code).toBe("conflict");
  });

  test("429: rate_limited, with when to retry", async () => {
    fake.script({ path: "/conversations", status: 429, body: { type: "error.list", errors: [{ code: "rate_limit_exceeded", message: "Exceeded rate limit" }] } });
    const e = await fails(execute(msg, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable, the conversation may have been created", async () => {
    fake.script({ path: "/conversations", status: 500 });
    const e = await fails(execute(msg, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been created");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/conversations", drop: true });
    expect((await fails(execute(msg, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, nothing was sent", async () => {
    const e = await fails(execute(msg, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("nothing was sent");
  });
});
