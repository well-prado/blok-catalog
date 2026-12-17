// smtp/send-email@1 against the fake SMTP sink: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BUSY, DROPPED, FAKE_PASSWORD, FAKE_USER, REJECTED, startFakeSmtp } from "../fake/server";
import contract from "../nodes/v1/smtp/send-email/send-email.contract.json";
import execute from "../nodes/v1/smtp/send-email/send-email";

const fake = startFakeSmtp();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const smtp = (over: Record<string, unknown> = {}) => ({
  host: fake.host,
  port: fake.port,
  user: FAKE_USER,
  password: FAKE_PASSWORD,
  secure: false,
  ...over,
});
const ctx = (over: Record<string, unknown> = {}, conn: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:welcome",
  attempt: 1,
  stepStarts: 1,
  connections: { smtp: smtp(conn) },
  ...over,
});
const email = { from: "App <hello@example.com>", to: "ana@example.com", subject: "Welcome", text: "Hi Ana" };

// The thrown error, checked for a declared code and for never carrying the password.
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_PASSWORD);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  for (const k of Object.keys(out)) expect(Object.keys(properties)).toContain(k);
  for (const k of required) expect(out).toHaveProperty(k);
}

test("sends once with the login, and answers the Message-ID and the recipients taken", async () => {
  const out = await execute({ ...email, html: "<p>Hi Ana</p>", replyTo: "help@example.com" }, ctx());
  expect(out).toMatchObject({ status: "sent", accepted: ["ana@example.com"], rejected: [] });
  expect(out.messageId).toMatch(/^<.+>$/);
  fitsContract(out);
  expect(fake.received).toHaveLength(1);
  const [mail] = fake.received;
  expect(mail).toMatchObject({ from: "hello@example.com", to: ["ana@example.com"], user: FAKE_USER });
  for (const part of ["Subject: Welcome", "Reply-To: help@example.com", `Message-ID: ${out.messageId}`, "Hi Ana", "<p>Hi Ana</p>"])
    expect(mail!.data).toContain(part);
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute(email, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent" });
  fitsContract(out);
  expect(fake.connections()).toBe(0);
});

test("outside a run (stepStarts null) it sends", async () => {
  expect(await execute(email, ctx({ stepStarts: null, stepKey: null }))).toMatchObject({ status: "sent" });
});

test("port and secure given as text, the way connection fields are stored", async () => {
  expect(await execute(email, ctx({}, { port: String(fake.port), secure: "false" }))).toMatchObject({ status: "sent" });
});

test("a recipient refused among others: sent to the rest, the refused one in rejected", async () => {
  const out = await execute({ ...email, to: ["ana@example.com", REJECTED] }, ctx());
  expect(out).toMatchObject({ status: "sent", accepted: ["ana@example.com"], rejected: [REJECTED] });
  expect(fake.received[0]!.to).toEqual(["ana@example.com"]);
});

test("no host in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute(email, ctx({}, { host: undefined })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined(); // not a business error: an unexpected 500
  expect(fake.connections()).toBe(0);
});

describe("errors", () => {
  test("a wrong password: smtp_refused, and the message does not carry it", async () => {
    const e = await failure(execute(email, ctx({}, { password: "not-the-password" })));
    expect(e.code).toBe("smtp_refused");
    expect(e.message).toContain("535");
    expect(e.message).not.toContain("not-the-password");
    expect(fake.received).toHaveLength(0);
  });

  test("no login where the server asks for one: smtp_refused", async () => {
    const e = await failure(execute(email, ctx({}, { user: undefined, password: undefined })));
    expect(e.code).toBe("smtp_refused");
    expect(e.message).toContain("530");
  });

  test("every recipient refused: smtp_refused, in the server's words", async () => {
    const e = await failure(execute({ ...email, to: REJECTED }, ctx()));
    expect(e.code).toBe("smtp_refused");
    expect(e.message).toContain("550 5.1.1");
  });

  test("a temporary 4xx (too many messages): smtp_rate_limited", async () => {
    const e = await failure(execute({ ...email, to: BUSY }, ctx()));
    expect(e.code).toBe("smtp_rate_limited");
    expect(e.message).toContain("451");
  });

  test("the connection closes after the email was taken: smtp_unreachable, it may have been sent", async () => {
    const e = await failure(execute({ ...email, to: DROPPED }, ctx()));
    expect(e.code).toBe("smtp_unreachable");
    expect(e.message).toContain("may have been sent");
    expect(fake.received).toHaveLength(1);
  });

  test("nothing listening: smtp_unreachable", async () => {
    expect((await failure(execute(email, ctx({}, { port: 1 })))).code).toBe("smtp_unreachable");
  });
});
