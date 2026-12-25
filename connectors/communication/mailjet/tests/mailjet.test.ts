// The mailjet nodes against the fake Mailjet: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendEmail from "../nodes/v1/mailjet/send-email/send-email";
import sendEmailContract from "../nodes/v1/mailjet/send-email/send-email.contract.json";
import addToList from "../nodes/v1/mailjet/add-to-list/add-to-list";
import addToListContract from "../nodes/v1/mailjet/add-to-list/add-to-list.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-mailjet-apikey", secretKey: "fake-mailjet-secretkey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { mailjet: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("mailjet/send-email@1", () => {
  const input = { to: [ "Ada <ada@example.com>" ], from: "hello@example.com", subject: "Hi", text: "Hello" };

  test("POST /v3.1/send: what it sends and what it answers", async () => {
    const out = await sendEmail(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "456", provider: "mailjet" } as any);
    fits(out, sendEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v3.1/send");
    expect(req.body).toEqual({ Messages: [ { From: { Email: "hello@example.com" }, To: [ { Email: "ada@example.com", Name: "Ada" } ], Subject: "Hi", TextPart: "Hello" } ] });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendEmail(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendEmailContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("mailjet/add-to-list@1", () => {
  const input = { listId: "9", email: "ada@example.com" };

  test("POST /v3/REST/contactslist/9/managecontact: what it sends and what it answers", async () => {
    const out = await addToList(input as any, ctx());
    expect(out).toEqual({ contactId: "77" } as any);
    fits(out, addToListContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v3/REST/contactslist/9/managecontact");
    expect(req.body).toEqual({ Email: "ada@example.com", Action: "addnoforce" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendEmail, { to: [ "Ada <ada@example.com>" ], from: "hello@example.com", subject: "Hi", text: "Hello" }, sendEmailContract, "/v3.1/send"],
  [addToList, { listId: "9", email: "ada@example.com" }, addToListContract, "/v3/REST/contactslist/9/managecontact"],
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
    const e: any = await run(input, ctx({ connections: { mailjet: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

test("headers of its own, a file and an image inside the html", async () => {
  await sendEmail({ to: ["ada@example.com"], from: "hello@example.com", subject: "Hi", text: "Hello", headers: { "X-Order": "7" }, attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }, { filename: "logo.png", contentBase64: "iVBORw==", contentType: "image/png", contentId: "logo" }] }, ctx());
  expect((fake.requests.at(-1)!.body as any).Messages[0]).toMatchObject({
    Headers: { "X-Order": "7" },
    Attachments: [{ Filename: "a.txt", Base64Content: "aGk=", ContentType: "text/plain" }],
    InlinedAttachments: [{ Filename: "logo.png", Base64Content: "iVBORw==", ContentType: "image/png", ContentID: "logo" }],
  });
});
