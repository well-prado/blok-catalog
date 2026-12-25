// smtp/send-email@1 against the fake SMTP sink: one test per behaviour the contract promises.
import { generateKeyPairSync } from "node:crypto";
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { BAD_SYNTAX, BUSY, CLOSING, DROPPED, FAKE_PASSWORD, FAKE_USER, REJECTED, RELAY_DENIED, startFakeSmtp } from "../fake/server";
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
  expect(out).toMatchObject({ status: "sent", accepted: ["ana@example.com"], rejected: [], provider: "smtp" });
  expect(out.messageId).toMatch(/^<.+>$/);
  expect(out.id).toBe(out.messageId!);
  fitsContract(out);
  expect(fake.received).toHaveLength(1);
  const [mail] = fake.received;
  expect(mail).toMatchObject({ from: "hello@example.com", to: ["ana@example.com"], user: FAKE_USER });
  for (const part of ["Subject: Welcome", "Reply-To: help@example.com", `Message-ID: ${out.messageId}`, "Hi Ana", "<p>Hi Ana</p>"])
    expect(mail!.data).toContain(part);
});

test("a step that started before sends nothing and answers maybe_sent", async () => {
  const out = await execute(email, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_sent", id: "", provider: "smtp" });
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

test("email/send@1's cc and bcc reach the envelope", async () => {
  await execute({ ...email, cc: ["c@example.com"], bcc: "b@example.com" }, ctx());
  expect(fake.received[0]!.to).toEqual(["ana@example.com", "c@example.com", "b@example.com"]);
  expect(fake.received[0]!.data).toContain("Cc: c@example.com");
  // The bcc address is in no header. A bare substring check matched the random Message-ID ("...4d1b@example.com").
  expect(fake.received[0]!.data).not.toMatch(/^Bcc:/im);
  expect(fake.received[0]!.data).not.toMatch(/(^|[\s<,:])b@example\.com/m);
});

test("fits email/send@1", async () => {
  const iface = await Bun.file(new URL("../../../../interfaces/email/send@1.json", import.meta.url)).json();
  expect(contract.implements).toBe("email/send@1");
  for (const f of iface.input.required) expect(Object.keys(contract.input.properties)).toContain(f);
  for (const f of contract.input.required) expect(Object.keys(iface.input.properties)).toContain(f);
  for (const f of iface.output.required) expect(contract.output.required).toContain(f);
});

describe("errors", () => {
  test("no recipient: invalid_input before connecting", async () => {
    expect((await failure(execute({ ...email, to: [] }, ctx()))).code).toBe("invalid_input");
    expect(fake.connections()).toBe(0);
  });

  test("a wrong password (535): unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute(email, ctx({}, { password: "not-the-password" })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("535");
    expect(e.message).not.toContain("not-the-password");
    expect(fake.received).toHaveLength(0);
  });

  test("no login where the server asks for one (530): unauthorized", async () => {
    const e = await failure(execute(email, ctx({}, { user: undefined, password: undefined })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).toContain("530");
  });

  test("every recipient refused (550): provider_rejected, in the server's words", async () => {
    const e = await failure(execute({ ...email, to: REJECTED }, ctx()));
    expect(e.code).toBe("provider_rejected");
    expect(e.message).toContain("550 5.1.1");
  });

  test("a temporary 4xx (too many messages): rate_limited", async () => {
    const e = await failure(execute({ ...email, to: BUSY }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("451");
  });

  test("a policy refusal (550 5.7.1 relay denied): forbidden", async () => {
    expect((await failure(execute({ ...email, to: RELAY_DENIED }, ctx()))).code).toBe("forbidden");
  });

  test("an address the server cannot read (553): invalid_input", async () => {
    expect((await failure(execute({ ...email, to: BAD_SYNTAX }, ctx()))).code).toBe("invalid_input");
  });

  test("421 (the server is closing): upstream_unavailable", async () => {
    const e = await failure(execute({ ...email, to: CLOSING }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("421");
  });

  test("the connection closes after the email was taken: upstream_unavailable, it may have been sent", async () => {
    const e = await failure(execute({ ...email, to: DROPPED }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
    expect(fake.received).toHaveLength(1);
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(email, ctx({}, { port: 1 })))).code).toBe("upstream_unavailable");
  });
});

test("headers of its own, a file and an image inside the html", async () => {
  await execute({ ...email, html: '<img src="cid:logo">', headers: { "X-Order": "7" }, attachments: [{ filename: "a.txt", contentBase64: "aGk=", contentType: "text/plain" }, { filename: "logo.png", contentBase64: "iVBORw==", contentType: "image/png", contentId: "logo" }] }, ctx());
  const { data } = fake.received[0]!;
  for (const part of ["X-Order: 7", "filename=a.txt", "aGk=", "Content-ID: <logo>", "Content-Disposition: inline; filename=logo.png", "iVBORw=="]) expect(data).toContain(part);
});

test("signs with DKIM when the connection has the key", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  await execute(email, ctx({}, { dkimDomain: "example.com", dkimSelector: "s1", dkimPrivateKey: privateKey }));
  expect(fake.received[0]!.data).toMatch(/DKIM-Signature: [^]*d=example\.com;[^]*s=s1/);
});

test("requireTLS sends nothing to a server with no STARTTLS", async () => {
  const e = await failure(execute(email, ctx({}, { requireTLS: "true" })));
  expect([e.code, e.message]).toEqual(["provider_rejected", expect.stringContaining("nothing was sent")]);
  expect(fake.received).toHaveLength(0);
});

test("requireTLS and ignoreTLS together: invalid_input, before connecting", async () => {
  expect((await failure(execute(email, ctx({}, { requireTLS: true, ignoreTLS: true })))).code).toBe("invalid_input");
  expect(fake.connections()).toBe(0);
});
