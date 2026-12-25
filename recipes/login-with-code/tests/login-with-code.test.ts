// The recipe ejected into a real app with the resend connector and the @blok/auth block, run under blokctl dev
// --workers against Resend's fake, with BLOK_JWT_SECRET set so dev takes the real tokens blokctl serve would.
import { Database } from "bun:sqlite";
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FAKE_API_KEY, startFakeResend } from "../../../connectors/communication/resend/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const JWT_SECRET = "test-jwt-secret-0123456789abcdef0123456789";
const OTP_SECRET = "test-otp-secret-0123456789abcdef0123456789";
const FROM = "App <login@example.com>";

describe.skipIf(!hasBlokctl)("login-with-code", () => {
  const resend = startFakeResend();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("login-with-code", {
      connections: {
        otp: { provider: "secret", fields: { secret: OTP_SECRET } },
        jwt: { provider: "jwt", fields: { secret: JWT_SECRET } },
        resend: { provider: "resend", fields: { apiKey: FAKE_API_KEY, apiBase: resend.url } },
      },
      env: { BLOK_JWT_SECRET: JWT_SECRET, BLOK_PUBLIC_LOGIN_FROM: FROM },
      workers: true,
      edit: (dir) => {
        const file = join(dir, "blok.json");
        writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), redact: ["code"] }, null, 2));
      },
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    resend.stop();
  });

  let ips = 0;
  const post = async (path: string, body: unknown, ip = `198.51.100.${++ips}`) => {
    const res = await fetch(`${app.url}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const mailsTo = (email: string) => resend.sent.filter((m) => m.to.includes(email));
  // Asks for a code and reads it from the e-mail Resend got.
  const codeFor = async (email: string) => {
    const before = mailsTo(email).length;
    const res = await post("/auth/code", { email });
    expect([202, 503]).toContain(res.status);
    const mail = await eventually(() => mailsTo(email).length > before && mailsTo(email).at(-1), 20_000);
    return /(\d{6})/.exec(mail.text)![1]!;
  };
  const db = () => {
    const opened = new Database(join(app.dir, ".blok/dev.sqlite"));
    opened.run("PRAGMA busy_timeout = 5000"); // the app may be writing
    return opened;
  };
  // RFC 6238 (SHA-1, 6 digits, 30-second steps) of a base32 secret, as an authenticator app computes it.
  const totp = (secret: string, step: number) => {
    const bits = [...secret].map((ch) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch).toString(2).padStart(5, "0")).join("");
    const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac = createHmac("sha1", key).update(counter).digest();
    const offset = mac[mac.length - 1]! & 0x0f;
    return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  };
  const claims = (token: string) => JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString());

  test("the code e-mailed signs in: an @blok/auth user, a token blokctl serve accepts, a refresh token that renews", async () => {
    const sent = await post("/auth/code", { email: " Ana@Example.com " });
    expect(sent).toMatchObject({ status: 202, body: { status: "sent" } });
    const [mail] = await eventually(() => mailsTo("ana@example.com").length && mailsTo("ana@example.com"));
    expect(mail.from).toBe(FROM);
    const code = /(\d{6})/.exec(mail.text)![1]!;
    expect(mail.html).toContain(code);

    const row = db().query("SELECT * FROM login_codes WHERE email = ?").get("ana@example.com") as any;
    expect(row.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(code); // only the keyed hash is kept

    const res = await post("/auth/code/verify", { email: "ana@example.com", code });
    const { userId, token, refreshToken } = res.body;
    expect(res.status).toBe(200);
    expect(userId).toMatch(/^usr_/);
    expect(res.body.expiresIn).toBe(900);
    expect(refreshToken).toMatch(/^rt_/);
    const c = claims(token);
    expect(c).toMatchObject({ sub: userId, email: "ana@example.com" });
    expect(c.exp - c.iat).toBe(900);

    // The block's own routes take this session: /auth/me reads the user, /auth/refresh renews it.
    const me = await fetch(`${app.url}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ subject: userId });
    const renewed = await post("/auth/refresh", { refreshToken });
    expect(renewed.status).toBe(200);
    expect(renewed.body.userId).toBe(userId);
    expect(claims(renewed.body.token).sub).toBe(userId);
    expect((await fetch(`${app.url}/auth/me`, { headers: { authorization: `Bearer ${token}x` } })).status).toBe(401);

    // A second sign-in finds the same user; the user has no password /auth/login would take.
    const again = await post("/auth/code/verify", { email: "ana@example.com", code: await codeFor("ana@example.com") });
    expect(again.body.userId).toBe(userId);
    expect((await post("/auth/login", { email: "ana@example.com", password: "passwordless" })).status).toBe(401);
    // auth/issue-session@1 made the user without a password ("!" matches none).
    const user = db().query("SELECT password_hash FROM blok_auth_users WHERE id = ?").get(userId) as any;
    expect(user.password_hash).toBe("!");
  }, 30_000);

  test("a user with two-factor sign-in on also sends totpCode; the same code works again after a refusal", async () => {
    const first = await post("/auth/code/verify", { email: "tom@example.com", code: await codeFor("tom@example.com") });
    expect(first.status).toBe(200);
    // A confirmed TOTP, as @blok/auth's POST /auth/totp/confirm (--with totp) leaves it.
    const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    const d = db();
    d.run("INSERT INTO blok_auth_totp (user_id, secret, confirmed_at, created_at) VALUES (?, ?, 1, 1)", [first.body.userId, secret]);
    d.close();

    const code = await codeFor("tom@example.com");
    expect(await post("/auth/code/verify", { email: "tom@example.com", code })).toMatchObject({ status: 401, body: { error: "totp_required" } });
    const now = Math.floor(Date.now() / 1000 / 30);
    const wrong = [now - 1, now, now + 1].map((step) => totp(secret, step));
    const notOne = ["000000", "111111", "222222", "333333"].find((c) => !wrong.includes(c))!;
    expect(await post("/auth/code/verify", { email: "tom@example.com", code, totpCode: notOne })).toMatchObject({ status: 401, body: { error: "invalid_totp" } });
    const ok = await post("/auth/code/verify", { email: "tom@example.com", code, totpCode: totp(secret, now) });
    expect(ok.status).toBe(200);
    expect(ok.body.userId).toBe(first.body.userId);
    // The refusals rolled back: the code was spent only by the sign-in that worked.
    expect((await post("/auth/code/verify", { email: "tom@example.com", code, totpCode: totp(secret, now + 1) })).status).toBe(401);
  }, 30_000);

  test("a code works once", async () => {
    const code = await codeFor("once@example.com");
    expect((await post("/auth/code/verify", { email: "once@example.com", code })).status).toBe(200);
    const reused = await post("/auth/code/verify", { email: "once@example.com", code });
    expect(reused).toMatchObject({ status: 401, body: { error: "invalid_code" } });
  }, 30_000);

  test("a wrong code, another e-mail's code, a superseded or an expired code are refused", async () => {
    const code = await codeFor("bia@example.com");
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
    expect((await post("/auth/code/verify", { email: "bia@example.com", code: wrong })).status).toBe(401);
    expect((await post("/auth/code/verify", { email: "nobody@example.com", code })).status).toBe(401);

    const newer = await codeFor("bia@example.com");
    if (newer !== code) expect((await post("/auth/code/verify", { email: "bia@example.com", code })).status).toBe(401);

    const d = db();
    d.run("UPDATE login_codes SET expires_at = '2000-01-01T00:00:00.000Z' WHERE email = ? AND spent_at IS NULL", ["bia@example.com"]);
    d.close();
    expect((await post("/auth/code/verify", { email: "bia@example.com", code: newer })).status).toBe(401);
  }, 30_000);

  test("after 5 attempts on an e-mail even the right code is a 429", async () => {
    const code = await codeFor("guess@example.com");
    for (let i = 0; i < 5; i++) expect((await post("/auth/code/verify", { email: "guess@example.com", code: "000000" === code ? "111111" : "000000" })).status).toBe(401);
    expect(await post("/auth/code/verify", { email: "guess@example.com", code })).toMatchObject({ status: 429, body: { error: "too_many_attempts" } });
  }, 30_000);

  test("an e-mail gets at most 3 codes in 10 minutes; a bad e-mail or code shape is refused", async () => {
    for (let i = 0; i < 3; i++) expect((await post("/auth/code", { email: "spam@example.com" })).status).toBe(202);
    expect(await post("/auth/code", { email: "spam@example.com" })).toMatchObject({ status: 429, body: { error: "too_many_requests" } });
    expect((await post("/auth/code", { email: "not-an-email" })).status).toBe(400);
    expect((await post("/auth/code/verify", { email: "spam@example.com", code: "12ab56" })).status).toBe(422);
  }, 30_000);

  test("while Resend is down the code is sent once Resend is back, once", async () => {
    resend.script({ method: "POST", path: "/emails", status: 503, times: 2 });
    const code = await codeFor("outage@example.com");
    await Bun.sleep(1000);
    expect(mailsTo("outage@example.com").length).toBe(1);
    expect((await post("/auth/code/verify", { email: "outage@example.com", code })).status).toBe(200);
  }, 40_000);
});
