// The brevo nodes against the fake Brevo API: one test per behaviour their contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, startFakeBrevo } from "../fake/server";
import contactContract from "../nodes/v1/brevo/add-contact/add-contact.contract.json";
import addContact from "../nodes/v1/brevo/add-contact/add-contact";
import emailContract from "../nodes/v1/brevo/send-email/send-email.contract.json";
import sendEmail from "../nodes/v1/brevo/send-email/send-email";

const fake = startFakeBrevo();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ brevo: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:mail", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}
function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("brevo/add-contact@1", () => {
  test("201: created, with the api-key header, its lists and updateEnabled on by default", async () => {
    const out = await addContact({ email: "Ana@Example.com", attributes: { FIRSTNAME: "Ana" }, listIds: [2], extId: "u_1" }, ctx());
    expect(out).toEqual({ status: "created", id: 1 });
    fitsContract(out, contactContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/v3/contacts" });
    expect(r.headers.get("api-key")).toBe(FAKE_KEY);
    expect(r.body).toEqual({ email: "ana@example.com", attributes: { FIRSTNAME: "Ana" }, listIds: [2], updateEnabled: true, ext_id: "u_1" });
  });

  test("204: the same e-mail again is updated", async () => {
    await addContact({ email: "ana@example.com", listIds: [2] }, ctx());
    expect(await addContact({ email: "ana@example.com", listIds: [3] }, ctx())).toEqual({ status: "updated", id: null });
    expect(fake.contacts.get("ana@example.com")!.listIds).toEqual([2, 3]);
  });

  test("no apiKey: a configuration error, nothing sent", async () => {
    const e: any = await addContact({ email: "a@b.co" }, ctx({ connections: { brevo: { apiBase: fake.url } } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("not an e-mail: invalid_input, nothing sent", async () => {
      expect((await failure(addContact({ email: "nope" }, ctx()), contactContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("an existing contact with updateEnabled false: conflict", async () => {
      await addContact({ email: "a@b.co" }, ctx());
      const e = await failure(addContact({ email: "a@b.co", updateEnabled: false }, ctx()), contactContract);
      expect(e).toMatchObject({ code: "conflict" });
      expect(e.message).toContain("Contact already exist");
    });
    test("an unknown list: not_found", async () => {
      expect((await failure(addContact({ email: "a@b.co", listIds: [99] }, ctx()), contactContract)).code).toBe("not_found");
    });
    test("Brevo refuses a parameter: invalid_input", async () => {
      fake.script({ path: "/v3/contacts", status: 400, body: { code: "invalid_parameter", message: "Invalid phone number" } });
      expect((await failure(addContact({ email: "a@b.co", attributes: { SMS: "x" } }, ctx()), contactContract)).code).toBe("invalid_input");
    });
    test("a wrong key: unauthorized, and the message does not carry it", async () => {
      const e = await failure(addContact({ email: "a@b.co" }, ctx({ connections: conn({ apiKey: "xkeysib-wrong-1" }) })), contactContract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).not.toContain("xkeysib-wrong-1");
    });
    test("403: forbidden", async () => {
      fake.script({ path: "/v3/contacts", status: 403, body: { code: "permission_denied", message: "Unrecognised IP address" } });
      expect((await failure(addContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("forbidden");
    });
    test("402: quota_exceeded", async () => {
      fake.script({ path: "/v3/contacts", status: 402, body: { code: "payment_required", message: "Contact limit reached" } });
      expect((await failure(addContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("quota_exceeded");
    });
    test("an unexpected 4xx: provider_rejected", async () => {
      fake.script({ path: "/v3/contacts", status: 405, body: { code: "method_not_allowed", message: "x" } });
      expect((await failure(addContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("provider_rejected");
    });
    test("429: rate_limited", async () => {
      fake.script({ path: "/v3/contacts", status: 429, body: { code: "too_many_requests", message: "slow down" } });
      expect((await failure(addContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("rate_limited");
    });
    test("a 5xx, a dropped connection, nothing listening: upstream_unavailable", async () => {
      fake.script({ path: "/v3/contacts", status: 500 });
      expect((await failure(addContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/v3/contacts", drop: true });
      expect((await failure(addContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("upstream_unavailable");
      expect((await failure(addContact({ email: "a@b.co" }, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), contactContract)).code).toBe("upstream_unavailable");
    });
  });
});

describe("brevo/send-email@1", () => {
  const mail = { to: ["Ana <ana@example.com>", "bia@example.com"], from: "Loja <loja@example.com>", subject: "Pedido 42", html: "<p>Oi</p>", text: "Oi" };

  test("sends once, in Brevo's shape, with the step key as idempotencyKey, and answers {id, provider}", async () => {
    const out = await sendEmail({ ...mail, replyTo: "suporte@example.com", attachments: [{ filename: "nota.txt", contentBase64: "b2k=" }], tags: ["order"] }, ctx());
    expect(out).toEqual({ id: "<20261220120000.000000000001@smtp-relay.mailin.fr>", provider: "brevo" });
    fitsContract(out, emailContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/v3/smtp/email" });
    expect(r.headers.get("api-key")).toBe(FAKE_KEY);
    expect(r.body).toEqual({
      sender: { email: "loja@example.com", name: "Loja" },
      to: [{ email: "ana@example.com", name: "Ana" }, { email: "bia@example.com" }],
      subject: "Pedido 42",
      htmlContent: "<p>Oi</p>",
      textContent: "Oi",
      replyTo: { email: "suporte@example.com" },
      attachment: [{ name: "nota.txt", content: "b2k=" }],
      tags: ["order"],
      headers: { idempotencyKey: "run_1:mail" },
    });
  });

  test("copies, and headers of its own beside the idempotency key", async () => {
    await sendEmail({ ...mail, cc: ["Bia <bia@example.com>"], bcc: ["c@example.com"], headers: { "X-Order": "7" } }, ctx());
    const { cc, bcc, headers } = fake.requests[0]!.body;
    expect({ cc, bcc }).toEqual({ cc: [{ email: "bia@example.com", name: "Bia" }], bcc: [{ email: "c@example.com" }] });
    expect(headers).toMatchObject({ "X-Order": "7", idempotencyKey: expect.any(String) });
  });

  test("a retried step sends the same key: Brevo answers the first id and sends once", async () => {
    const first = await sendEmail(mail, ctx());
    const again = await sendEmail(mail, ctx({ stepStarts: 2, attempt: 2 }));
    expect(again.id).toBe(first.id);
    expect(fake.sent).toHaveLength(1);
  });

  test("outside a run (no stepKey) it sends without an idempotencyKey", async () => {
    await sendEmail(mail, ctx({ stepKey: null, stepStarts: null }));
    expect(fake.requests[0]!.body.headers).toBeUndefined();
  });

  test("its input and output fit the email/send@1 interface", () => {
    expect(emailContract.implements).toBe("email/send@1");
    expect(Object.keys(emailContract.input.properties).sort()).toEqual(["attachments", "bcc", "cc", "from", "headers", "html", "replyTo", "subject", "tags", "text", "to"]);
    expect(Object.keys(emailContract.output.properties).sort()).toEqual(["id", "provider"]);
  });

  describe("errors", () => {
    test("no body, a bad address, bad base64: invalid_input, nothing sent", async () => {
      expect((await failure(sendEmail({ ...mail, html: undefined, text: undefined }, ctx()), emailContract)).code).toBe("invalid_input");
      expect((await failure(sendEmail({ ...mail, to: ["Ana <ana>"] }, ctx()), emailContract)).code).toBe("invalid_input");
      expect((await failure(sendEmail({ ...mail, attachments: [{ filename: "a", contentBase64: "not base64!" }] }, ctx()), emailContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });
    test("an unverified sender: invalid_input, in Brevo's words", async () => {
      const e = await failure(sendEmail({ ...mail, from: "x@unverified.example" }, ctx()), emailContract);
      expect(e.code).toBe("invalid_input");
      expect(e.message).toContain("Sender is not valid");
    });
    test("a wrong key: unauthorized", async () => {
      expect((await failure(sendEmail(mail, ctx({ connections: conn({ apiKey: "nope" }) })), emailContract)).code).toBe("unauthorized");
    });
    test("403: forbidden", async () => {
      fake.script({ path: "/v3/smtp/email", status: 403, body: { code: "permission_denied", message: "Unrecognised IP address" } });
      expect((await failure(sendEmail(mail, ctx()), emailContract)).code).toBe("forbidden");
    });
    test("not_enough_credits: quota_exceeded", async () => {
      fake.script({ path: "/v3/smtp/email", status: 402, body: { code: "not_enough_credits", message: "Not enough credits" } });
      expect((await failure(sendEmail(mail, ctx()), emailContract)).code).toBe("quota_exceeded");
    });
    test("an unexpected 4xx: provider_rejected", async () => {
      fake.script({ path: "/v3/smtp/email", status: 404, body: { code: "document_not_found", message: "Template not found" } });
      expect((await failure(sendEmail(mail, ctx()), emailContract)).code).toBe("provider_rejected");
    });
    test("429: rate_limited", async () => {
      fake.script({ path: "/v3/smtp/email", status: 429, body: { code: "too_many_requests", message: "slow" } });
      expect((await failure(sendEmail(mail, ctx()), emailContract)).code).toBe("rate_limited");
    });
    test("a 5xx, a 201 without messageId, nothing listening: upstream_unavailable", async () => {
      fake.script({ path: "/v3/smtp/email", status: 502 });
      expect((await failure(sendEmail(mail, ctx()), emailContract)).code).toBe("upstream_unavailable");
      fake.script({ path: "/v3/smtp/email", status: 201, body: {} });
      expect((await failure(sendEmail(mail, ctx()), emailContract)).code).toBe("upstream_unavailable");
      expect((await failure(sendEmail(mail, ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), emailContract)).code).toBe("upstream_unavailable");
    });
  });
});

test("no answer in time: timeout (both nodes)", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new DOMException("The operation timed out.", "TimeoutError"))) as unknown as typeof fetch;
  try {
    expect((await failure(addContact({ email: "a@b.co" }, ctx()), contactContract)).code).toBe("timeout");
    expect((await failure(sendEmail({ to: ["a@b.co"], from: "c@d.co", subject: "s", text: "t" }, ctx()), emailContract)).code).toBe("timeout");
  } finally {
    globalThis.fetch = real;
  }
});
