// The recipe ejected into a real app with the turnstile and resend connectors, run under blokctl dev --workers
// against their fakes: a message that passes the captcha is kept and e-mailed to the team once.
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_SECRET, PASS_TOKEN, USED_TOKEN, startFakeTurnstile } from "../../../connectors/security/turnstile/fake/server";
import { FAKE_API_KEY, startFakeResend } from "../../../connectors/communication/resend/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const TEAM = "contato@example.com";
const FROM = "Site <site@example.com>";

describe.skipIf(!hasBlokctl)("contact-form", () => {
  const turnstile = startFakeTurnstile();
  const resend = startFakeResend();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("contact-form", {
      connections: {
        captcha: { provider: "turnstile", fields: { secret: FAKE_SECRET, apiBase: turnstile.url } },
        resend: { provider: "resend", fields: { apiKey: FAKE_API_KEY, apiBase: resend.url } },
      },
      env: { BLOK_PUBLIC_CONTACT_TO: TEAM, BLOK_PUBLIC_CONTACT_FROM: FROM },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    turnstile.stop();
    resend.stop();
  });
  beforeEach(() => turnstile.reset()); // PASS_TOKEN passes once per reset

  let ips = 0;
  const freshIp = () => `203.0.113.${++ips}`;
  const send = async (body: Record<string, unknown>, ip = freshIp()) => {
    const res = await fetch(`${app.url}/contact`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ name: "Ana Souza", email: "ana@example.com", message: "Olá!", captchaToken: PASS_TOKEN, ...body }),
    });
    return { status: res.status, body: await res.json() };
  };
  const rows = (sql: string, ...params: string[]) => {
    const db = new Database(join(app.dir, ".blok/dev.sqlite"), { readonly: true });
    try {
      return db.query(sql).all(...params) as any[];
    } finally {
      db.close();
    }
  };
  const mailsFrom = (sender: string) => resend.sent.filter((m) => m.reply_to === sender || m.replyTo === sender || String(m.text).includes(sender));

  test("a message that passes the captcha is kept and e-mailed to the team once", async () => {
    const ip = freshIp();
    const res = await send({ email: " Bia@Example.com ", subject: "Orçamento", message: "Quero um orçamento." }, ip);
    const id = res.body.id;
    expect(res.status).toBe(201);
    expect(id).toMatch(/^msg_/);
    expect(res.body.status).toBe("received");

    const [siteverify] = turnstile.requestsTo("/turnstile/v0/siteverify", "POST");
    const form = new URLSearchParams(String(siteverify!.body));
    expect(form.get("response")).toBe(PASS_TOKEN);
    expect(form.get("remoteip")).toBe(ip);

    const [mail] = await eventually(() => mailsFrom("bia@example.com").length && mailsFrom("bia@example.com"));
    expect(mail.from).toBe(FROM);
    expect(mail.to).toEqual([TEAM]);
    expect(mail.subject).toBe("Contato: Ana Souza");
    expect(mail.text).toContain("Quero um orçamento.");
    expect(mail.text).toContain("Assunto: Orçamento");
    expect(mail.text).toContain(id);
    const [row] = await eventually(() => {
      const r = rows("SELECT status, email, ip, email_id FROM contact_messages WHERE id = ?", id);
      return r[0]?.status === "notified" && r;
    });
    expect(row).toMatchObject({ email: "bia@example.com", ip, email_id: expect.any(String) });
    await Bun.sleep(1000);
    expect(mailsFrom("bia@example.com").length).toBe(1);
  }, 20_000);

  test("a captcha token used before (a resent form) is refused and nothing is kept", async () => {
    expect((await send({ email: "dup@example.com" })).status).toBe(201);
    const again = await send({ email: "dup@example.com" });
    expect(again.status).toBe(400);
    expect(again.body.error).toBe("captcha_failed");
    expect((await send({ email: "dup@example.com", captchaToken: USED_TOKEN })).status).toBe(400);
    expect(rows("SELECT id FROM contact_messages WHERE email = ?", "dup@example.com").length).toBe(1);
  }, 20_000);

  test("a wrong captcha token or a bad e-mail is a 400, an empty message a 422, and nothing is kept or sent", async () => {
    const bad = await send({ email: "forged@example.com", captchaToken: "made-up" });
    expect(bad).toMatchObject({ status: 400, body: { error: "captcha_failed" } });
    expect((await send({ email: "not-an-email" })).status).toBe(400);
    expect((await send({ email: "x@example.com", message: "" })).status).toBe(422);
    expect(rows("SELECT id FROM contact_messages WHERE email IN (?, ?)", "forged@example.com", "not-an-email").length).toBe(0);
  });

  test("an IP is limited to 5 messages an hour; the 6th is a 429 before the captcha is checked", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) expect((await send({ captchaToken: "made-up" }, ip)).status).toBe(400);
    const calls = turnstile.requests.length;
    const sixth = await send({}, ip);
    expect(sixth).toMatchObject({ status: 429, body: { error: "too_many_messages" } });
    expect(turnstile.requests.length).toBe(calls);
    expect((await send({ email: "other-ip@example.com" })).status).toBe(201); // another IP still gets through
  }, 20_000);

  test("while Resend is down the message is kept and its e-mail goes out once Resend is back", async () => {
    resend.script({ method: "POST", path: "/emails", status: 503, times: 2 });
    const res = await send({ email: "outage@example.com" });
    expect(res.status).toBe(201);
    await eventually(() => mailsFrom("outage@example.com").length, 30_000);
    await eventually(() => rows("SELECT status FROM contact_messages WHERE id = ?", res.body.id)[0]?.status === "notified");
    expect(mailsFrom("outage@example.com").length).toBe(1);
  }, 40_000);

  test("while Turnstile is down the form answers 503 or retries, and never keeps an unchecked message", async () => {
    turnstile.script({ method: "POST", path: "/turnstile/v0/siteverify", status: 503, times: 100 });
    const res = await send({ email: "captcha-down@example.com" });
    expect([202, 503]).toContain(res.status);
    await Bun.sleep(1500);
    expect(rows("SELECT id FROM contact_messages WHERE email = ?", "captcha-down@example.com").length).toBe(0);
  }, 20_000);
});
