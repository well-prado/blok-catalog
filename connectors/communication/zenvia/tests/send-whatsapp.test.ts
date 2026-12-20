// zenvia/send-whatsapp@1 against the fake Zenvia API v2: one test per behaviour the contract promises.
import { describe, expect, test } from "bun:test";
import { FAKE_TIMESTAMP, FAKE_TOKEN, UNKNOWN_TEMPLATE } from "../fake/server";
import contract from "../nodes/v1/zenvia/send-whatsapp/send-whatsapp.contract.json";
import execute from "../nodes/v1/zenvia/send-whatsapp/send-whatsapp";
import { failure, fitsContract, useFake } from "./helpers";

const { fake, ctx } = useFake();
const PATH = "/v2/channels/whatsapp/messages";
const TEMPLATE = "6b1d3f2e-0000-4000-8000-000000000001";
const input = { to: "+5511999990000", sender: "+551140040000", templateId: TEMPLATE, fields: { name: "Ana", code: "1234" } };

test("sends one template message with its fields, the numbers without +", async () => {
  const out = await execute(input, ctx());
  expect(out).toEqual({ status: "sent", provider: "zenvia", to: "+5511999990000", id: "00000000-0000-0000-0000-000000000001", timestamp: FAKE_TIMESTAMP });
  fitsContract(out, contract);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: PATH });
  expect(req.headers.get("x-api-token")).toBe(FAKE_TOKEN);
  expect(req.body).toEqual({
    from: "551140040000",
    to: "5511999990000",
    contents: [{ type: "template", templateId: TEMPLATE, fields: { name: "Ana", code: "1234" } }],
  });
});

test("a template without fields sends an empty fields object", async () => {
  await execute({ to: input.to, sender: input.sender, templateId: TEMPLATE }, ctx());
  expect(fake.requests[0]!.body.contents).toEqual([{ type: "template", templateId: TEMPLATE, fields: {} }]);
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute(input, ctx({ stepStarts: 3 }));
  expect(out).toEqual({ status: "maybe_sent", provider: "zenvia", to: "+5511999990000", id: "run_1:send" });
  fitsContract(out, contract);
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("no token: unauthorized, nothing sent", async () => {
    expect((await failure(execute(input, ctx({ connections: { zenvia: {} } })), contract)).code).toBe("unauthorized");
    expect(fake.requests).toHaveLength(0);
  });

  test("a number not in E.164: invalid_input, nothing sent", async () => {
    expect((await failure(execute({ ...input, to: "abc" }, ctx()), contract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("an unknown template: not_found", async () => {
    const e = await failure(execute({ ...input, templateId: UNKNOWN_TEMPLATE }, ctx()), contract);
    expect(e).toMatchObject({ code: "not_found", message: "Template not found (TEMPLATE_NOT_FOUND)" });
  });

  test("429: rate_limited", async () => {
    fake.script({ path: PATH, status: 429, body: { code: "TOO_MANY_REQUESTS", message: "Too many requests" } });
    expect((await failure(execute(input, ctx()), contract)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: PATH, status: 500, body: { code: "INTERNAL_ERROR", message: "Internal error" } });
    expect((await failure(execute(input, ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    const down = { zenvia: { token: FAKE_TOKEN, apiBase: "http://127.0.0.1:1" } };
    expect((await failure(execute(input, ctx({ connections: down })), contract)).code).toBe("upstream_unavailable");
  });
});
