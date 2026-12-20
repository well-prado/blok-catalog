// zenvia/send-sms@1 against the fake Zenvia API v2: one test per behaviour the contract promises.
import { describe, expect, test } from "bun:test";
import { FAKE_TIMESTAMP, FAKE_TOKEN } from "../fake/server";
import contract from "../nodes/v1/zenvia/send-sms/send-sms.contract.json";
import execute from "../nodes/v1/zenvia/send-sms/send-sms";
import { networkError } from "../nodes/v1/zenvia/lib/client";
import { failure, fitsContract, useFake } from "./helpers";

const { fake, ctx } = useFake();
const PATH = "/v2/channels/sms/messages";
const input = { to: "+5511999990000", text: "olá", sender: "minha-loja" };

test("implements sms/send@1", () => {
  expect(contract.implements).toBe("sms/send@1");
  for (const k of ["to", "text", "sender"]) expect(Object.keys(contract.input.properties)).toContain(k);
  for (const k of ["id", "provider"]) expect(Object.keys(contract.output.properties)).toContain(k);
});

test("sends one text message with the token in X-API-TOKEN and the number without +", async () => {
  const out = await execute(input, ctx());
  expect(out).toEqual({ status: "sent", provider: "zenvia", to: "+5511999990000", id: "00000000-0000-0000-0000-000000000001", timestamp: FAKE_TIMESTAMP });
  fitsContract(out, contract);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: PATH });
  expect(req.headers.get("x-api-token")).toBe(FAKE_TOKEN);
  expect(req.headers.get("content-type")).toContain("application/json");
  expect(req.body).toEqual({ from: "minha-loja", to: "5511999990000", contents: [{ type: "text", text: "olá" }] });
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute(input, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", provider: "zenvia", to: "+5511999990000", id: "run_1:send" });
  fitsContract(out, contract);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute(input, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
});

describe("errors", () => {
  test("no token in the connection: unauthorized, nothing sent", async () => {
    const e = await failure(execute(input, ctx({ connections: { zenvia: { apiBase: `${fake.url}/v2` } } })), contract);
    expect(e.code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("a number not in E.164: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ ...input, to: "11999990000" }, ctx()), contract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("no sender: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ to: input.to, text: "hi" }, ctx()), contract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a 400 from Zenvia: invalid_input, with its details", async () => {
    fake.script({ path: PATH, status: 400, body: { code: "VALIDATION_ERROR", message: "Validation error", details: [{ code: "INVALID", path: "from", message: "unknown sender" }] } });
    const e = await failure(execute(input, ctx()), contract);
    expect(e).toMatchObject({ code: "invalid_input", message: "Validation error (VALIDATION_ERROR): from unknown sender" });
  });

  test("a wrong token: unauthorized, and the message does not carry it", async () => {
    const wrong = { zenvia: { token: "wrong-zenvia-token", apiBase: `${fake.url}/v2` } };
    const e = await failure(execute(input, ctx({ connections: wrong })), contract);
    expect(e).toMatchObject({ code: "unauthorized", message: "Invalid API token (UNAUTHORIZED)" });
    expect(e.message).not.toContain("wrong-zenvia-token");
  });

  test("403: forbidden", async () => {
    fake.script({ path: PATH, status: 403, body: { code: "FORBIDDEN", message: "Channel not enabled" } });
    expect((await failure(execute(input, ctx()), contract)).code).toBe("forbidden");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: PATH, status: 429, body: { code: "TOO_MANY_REQUESTS", message: "Too many requests" } });
    expect((await failure(execute(input, ctx()), contract)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: PATH, status: 503 });
    const e = await failure(execute(input, ctx()), contract);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true });
    expect((await failure(execute(input, ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { zenvia: { token: FAKE_TOKEN, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute(input, ctx({ connections: down })), contract)).code).toBe("upstream_unavailable");
  });

  test("a fetch that timed out: timeout (not retried: the message may have gone out)", () => {
    const e: any = networkError(new DOMException("The operation timed out.", "TimeoutError"));
    expect(e.code).toBe("timeout");
    expect(contract.retryable).not.toContain("timeout");
  });

  test("retryable lists rate_limited and upstream_unavailable, not timeout (no idempotency key)", () => {
    expect(contract.retryable).toEqual(["rate_limited", "upstream_unavailable"]);
    expect(contract.errors).toContain("timeout");
  });
});
