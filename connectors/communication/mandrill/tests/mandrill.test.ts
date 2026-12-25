// The mandrill nodes against the fake Mailchimp Transactional: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendEmail from "../nodes/v1/mandrill/send-email/send-email";
import sendEmailContract from "../nodes/v1/mandrill/send-email/send-email.contract.json";
import sendTemplate from "../nodes/v1/mandrill/send-template/send-template";
import sendTemplateContract from "../nodes/v1/mandrill/send-template/send-template.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-mandrill-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { mandrill: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("mandrill/send-email@1", () => {
  const input = { to: [ "Ada <ada@example.com>" ], from: "hello@example.com", subject: "Hi", text: "Hello" };

  test("POST /messages/send: what it sends and what it answers", async () => {
    const out = await sendEmail(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "abc123", provider: "mandrill" } as any);
    fits(out, sendEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/messages/send");
    expect(req.body).toEqual({ key: "fake-mandrill-apikey", message: { from_email: "hello@example.com", to: [ { email: "ada@example.com", name: "Ada", type: "to" } ], subject: "Hi", text: "Hello" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendEmail(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendEmailContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([["ValidationError", "invalid_input"], ["Invalid_Key", "unauthorized"], ["PaymentRequired", "quota_exceeded"]])("HTTP 500 named %s: %s", async (name, code) => {
    fake.script({ path: "/messages/send", status: 500, body: { status: "error", code: -1, name, message: "the reason given" } });
    expect((await failure(sendEmail(input as any, ctx()), sendEmailContract, conn)).code).toBe(code);
  });

  test("a recipient it rejects: provider_rejected", async () => {
    fake.script({ path: "/messages/send", body: [{ email: "ada@example.com", status: "rejected", _id: "x", reject_reason: "hard-bounce" }] });
    const e = await failure(sendEmail(input as any, ctx()), sendEmailContract, conn);
    expect([e.code, e.message]).toEqual(["provider_rejected", "Mandrill refused ada@example.com: hard-bounce"]);
  });
});

describe("mandrill/send-template@1", () => {
  const input = { template: "welcome", to: "ada@example.com", variables: { NAME: "Ada" } };

  test("POST /messages/send-template: what it sends and what it answers", async () => {
    const out = await sendTemplate(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "abc124" } as any);
    fits(out, sendTemplateContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/messages/send-template");
    expect(req.body).toEqual({ key: "fake-mandrill-apikey", template_name: "welcome", template_content: [], message: { to: [ { email: "ada@example.com", type: "to" } ], global_merge_vars: [ { name: "NAME", content: "Ada" } ] } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendTemplate(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendTemplateContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendEmail, { to: [ "Ada <ada@example.com>" ], from: "hello@example.com", subject: "Hi", text: "Hello" }, sendEmailContract, "/messages/send"],
  [sendTemplate, { template: "welcome", to: "ada@example.com", variables: { NAME: "Ada" } }, sendTemplateContract, "/messages/send-template"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { mandrill: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

test("headers of its own, a file and an image inside the html", async () => {
  await sendEmail({ to: ["ada@example.com"], from: "hello@example.com", subject: "Hi", text: "Hello", replyTo: "help@example.com", headers: { "X-Order": "7" }, attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }, { filename: "logo.png", contentBase64: "iVBORw==", contentType: "image/png", contentId: "logo" }] }, ctx());
  expect((fake.requests.at(-1)!.body as any).message).toMatchObject({
    headers: { "X-Order": "7", "Reply-To": "help@example.com" },
    attachments: [{ type: "text/plain", name: "a.txt", content: "aGk=" }],
    images: [{ type: "image/png", name: "logo", content: "iVBORw==" }],
  });
});
