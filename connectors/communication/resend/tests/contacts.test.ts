// The resend nodes against the fake Resend: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/contacts";
import getEmail from "../nodes/v1/resend/get-email/get-email";
import getEmailContract from "../nodes/v1/resend/get-email/get-email.contract.json";
import cancelEmail from "../nodes/v1/resend/cancel-email/cancel-email";
import cancelEmailContract from "../nodes/v1/resend/cancel-email/cancel-email.contract.json";
import upsertContact from "../nodes/v1/resend/upsert-contact/upsert-contact";
import upsertContactContract from "../nodes/v1/resend/upsert-contact/upsert-contact.contract.json";
import removeContact from "../nodes/v1/resend/remove-contact/remove-contact";
import removeContactContract from "../nodes/v1/resend/remove-contact/remove-contact.contract.json";
import verifyWebhook from "../nodes/v1/resend/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/resend/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-resend-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { resend: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("resend/get-email@1", () => {
  const input = { emailId: "e1" };

  test("GET /emails/e1: what it sends and what it answers", async () => {
    const out = await getEmail(input as any, ctx());
    expect(out).toEqual({ emailId: "e1", lastEvent: "delivered", subject: "Hi", from: "hi@example.com", to: [ "ana@example.com" ], createdAt: "2026-12-01", scheduledAt: null } as any);
    fits(out, getEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/emails/e1");
  });
});

describe("resend/cancel-email@1", () => {
  const input = { emailId: "e1" };

  test("POST /emails/e1/cancel: what it sends and what it answers", async () => {
    const out = await cancelEmail(input as any, ctx());
    expect(out).toEqual({ status: "cancelled" } as any);
    fits(out, cancelEmailContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/emails/e1/cancel");
  });
});

describe("resend/upsert-contact@1", () => {
  const input = { email: "ana@example.com", firstName: "Ana" };

  test("PATCH /contacts/ana%40example.com: what it sends and what it answers", async () => {
    const out = await upsertContact(input as any, ctx());
    expect(out).toEqual({ contactId: "c1", created: false } as any);
    fits(out, upsertContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/contacts/ana%40example.com");
    expect(req.body).toEqual({ first_name: "Ana" });
  });

  test("nobody with this email: created", async () => {
    expect(await upsertContact({ email: "bia@example.com", segmentIds: ["s1"] }, ctx())).toEqual({ contactId: "c2", created: true });
    expect(fake.requests.at(-1)!.body).toEqual({ email: "bia@example.com", segments: [{ id: "s1" }] });
  });
});

describe("resend/remove-contact@1", () => {
  const input = { email: "ana@example.com" };

  test("DELETE /contacts/ana%40example.com: what it sends and what it answers", async () => {
    const out = await removeContact(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, removeContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/contacts/ana%40example.com");
  });

  test("already gone: no error", async () => {
    expect(await removeContact({ email: "bia@example.com" }, ctx())).toEqual({ deleted: false });
  });
});

describe("resend/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { resend: { webhookSecret: "whsec_ZmFrZS1ob29r" } }, ...over });
  const input = {"signature":"v1,hf81kkQ9jitQT24Pvze67qLEesbg8lvh1eWeEnizxsw=","timestamp":"1770000000","id":"msg_1","body":"{\"type\":\"email.bounced\",\"created_at\":\"2026-12-24T00:00:00Z\",\"data\":{\"email_id\":\"e1\",\"to\":[\"ana@example.com\"]}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"eventId":"msg_1","type":"email.bounced","data":{"email_id":"e1","to":["ana@example.com"]}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature, an old one: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "whsec_ZmFrZS1ob29r" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
    expect(await code({}, hookCtx({ now: 1770000605000 }))).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getEmail, { emailId: "e1" }, getEmailContract, "/emails/e1"],
  [cancelEmail, { emailId: "e1" }, cancelEmailContract, "/emails/e1/cancel"],
  [upsertContact, { email: "ana@example.com", firstName: "Ana" }, upsertContactContract, "/contacts/ana%40example.com"],
  [removeContact, { email: "ana@example.com" }, removeContactContract, "/contacts/ana%40example.com"],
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
    if (status === 404 && ["resend/upsert-contact@1","resend/remove-contact@1"].includes(contract.id)) return; // for these, a missing one is an answer
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a wrong key, which comes as a 400: unauthorized", async () => {
    fake.script({ path, status: 400, body: { statusCode: 400, message: "API key is invalid", name: "validation_error" }, times: 2 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("unauthorized");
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
    const e: any = await run(input, ctx({ connections: { resend: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
