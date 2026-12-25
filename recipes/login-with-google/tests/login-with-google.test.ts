// The recipe ejected into a real app with the oidc connector and the @blok/auth block, run under blokctl dev
// --workers against the oidc connector's fake provider (it stands in for Google), with BLOK_JWT_SECRET set so dev
// takes the real tokens blokctl serve would.
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { CLIENT_ID, CLIENT_SECRET, startFakeOidc } from "../../../connectors/identity/oidc/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const JWT_SECRET = "test-jwt-secret-0123456789abcdef0123456789";
const PUBLIC_URL = "https://app.example.com";
const CALLBACK = `${PUBLIC_URL}/auth/google/callback`;

describe.skipIf(!hasBlokctl)("login-with-google", () => {
  const oidc = startFakeOidc();
  const issuer = oidc.issuer("google");
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("login-with-google", {
      connections: {
        google: { provider: "oidc", fields: { issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET } },
        jwt: { provider: "jwt", fields: { secret: JWT_SECRET } },
      },
      env: { BLOK_JWT_SECRET: JWT_SECRET, BLOK_PUBLIC_URL: PUBLIC_URL },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    oidc.stop();
  });

  const cookiesOf = (res: Response) =>
    Object.fromEntries(res.headers.getSetCookie().map((c) => {
      const [pair] = c.split(";");
      const at = pair!.indexOf("=");
      return [pair!.slice(0, at), pair!.slice(at + 1)];
    }));
  const claims = (token: string) => JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString());
  // GET /auth/google: where it sends the browser, and the state cookie it sets.
  const start = async () => {
    const res = await fetch(`${app.url}/auth/google`, { redirect: "manual" });
    expect([302, 303]).toContain(res.status);
    const to = new URL(res.headers.get("location")!);
    return { to, setCookie: res.headers.getSetCookie().join("\n"), cookie: cookiesOf(res).oidc_state! };
  };
  // What Google does after the user agrees: a code for the challenge and nonce of that sign-in.
  const consent = (to: URL, claims: Record<string, unknown> = {}) =>
    oidc.grant({
      redirectUri: to.searchParams.get("redirect_uri")!,
      challenge: to.searchParams.get("code_challenge")!,
      claims: { nonce: to.searchParams.get("nonce"), ...claims },
    } as any);
  const callback = (code: string, state: string, cookie: string | null) =>
    fetch(`${app.url}/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}&scope=openid+email&authuser=0`, {
      redirect: "manual",
      headers: cookie === null ? {} : { cookie: `oidc_state=${cookie}` },
    });
  const signIn = async (claims: Record<string, unknown> = {}) => {
    const { to, cookie } = await start();
    const res = await callback(consent(to, claims), to.searchParams.get("state")!, cookie);
    return { res, cookies: cookiesOf(res) };
  };
  const db = () => {
    const opened = new Database(join(app.dir, ".blok/dev.sqlite"));
    opened.run("PRAGMA busy_timeout = 5000"); // the app may be writing
    return opened;
  };

  test("start sends the browser to the provider with PKCE, a state kept server side and in an HttpOnly cookie", async () => {
    const { to, setCookie, cookie } = await start();
    expect(`${to.origin}${to.pathname}`).toBe(`${issuer}/authorize`);
    expect(Object.fromEntries(to.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      redirect_uri: CALLBACK,
      response_type: "code",
      code_challenge_method: "S256",
    });
    expect(to.searchParams.get("scope")!.split(" ")).toEqual(expect.arrayContaining(["openid", "email", "profile"]));
    expect(cookie).toBe(to.searchParams.get("state"));
    expect(setCookie.toLowerCase()).toContain("httponly");
    const flow = db().query("SELECT * FROM oidc_flows WHERE state = ?").get(cookie) as any;
    expect(flow.nonce).toBe(to.searchParams.get("nonce"));
    expect(flow.code_verifier.length).toBeGreaterThanOrEqual(43);
    expect(to.toString()).not.toContain(flow.code_verifier); // only its challenge leaves the server
  });

  test("the callback signs in: a new @blok/auth user, session cookies serve accepts, renewed by the refresh cookie", async () => {
    const { res, cookies } = await signIn({ sub: "google-ana", email: "ana@gmail.com" });
    expect([302, 303]).toContain(res.status);
    expect(res.headers.get("location")).toBe("/");
    const token = cookies.blok_session!;
    const userId = claims(token).sub;
    expect(userId).toMatch(/^usr_/);
    expect(claims(token)).toMatchObject({ email: "ana@gmail.com" });
    expect(claims(token).exp - claims(token).iat).toBe(900);
    expect(cookies.blok_refresh).toMatch(/^rt_/);
    expect(cookies.oidc_state).toBe("");

    const me = await fetch(`${app.url}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(await me.json()).toMatchObject({ subject: userId });
    const byCookie = await fetch(`${app.url}/auth/me`, { headers: { cookie: `blok_session=${token}` } });
    expect(byCookie.status).toBe(200);

    const renewed = await fetch(`${app.url}/auth/session/refresh`, { method: "POST", headers: { cookie: `blok_refresh=${cookies.blok_refresh}` } });
    expect(renewed.status).toBe(200);
    expect(await renewed.json()).toMatchObject({ userId, expiresIn: 900 });
    const fresh = cookiesOf(renewed);
    expect(claims(fresh.blok_session!).sub).toBe(userId);
    expect(fresh.blok_refresh).not.toBe(cookies.blok_refresh);
    const spent = await fetch(`${app.url}/auth/session/refresh`, { method: "POST", headers: { cookie: `blok_refresh=${cookies.blok_refresh}` } });
    expect(spent.status).toBe(401); // a refresh token works once
    expect((await fetch(`${app.url}/auth/session/refresh`, { method: "POST" })).status).toBe(400);

    // The same Google account next time is the same user, even with another e-mail.
    const again = await signIn({ sub: "google-ana", email: "ana.souza@gmail.com" });
    expect(claims(again.cookies.blok_session!).sub).toBe(userId);
  }, 20_000);

  test("a verified e-mail an @blok/auth user already has signs in as that user", async () => {
    const d = db();
    d.run("INSERT INTO blok_auth_users (id, email, password_hash, adapter, created_at) VALUES ('usr_existing', 'bia@example.com', 'scrypt$x$y', 'sql', '2026-01-01')");
    d.close();
    const { cookies } = await signIn({ sub: "google-bia", email: "bia@example.com" });
    expect(claims(cookies.blok_session!).sub).toBe("usr_existing");
  }, 20_000);

  test("auth/issue-session@1 makes a new user without a password, linked by (issuer, subject)", async () => {
    const { cookies } = await signIn({ sub: "google-caio", email: "Caio@Example.com" });
    const userId = claims(cookies.blok_session!).sub;
    const d = db();
    expect(d.query("SELECT email, password_hash FROM blok_auth_users WHERE id = ?").get(userId)).toEqual({ email: "caio@example.com", password_hash: "!" });
    expect(d.query("SELECT user_id FROM user_identities WHERE issuer = ? AND subject = ?").get(issuer, "google-caio")).toEqual({ user_id: userId });
    d.close();
  }, 20_000);

  test("a user with two-factor sign-in on is refused: the redirect carries no authenticator code", async () => {
    const first = await signIn({ sub: "google-tom", email: "tom@example.com" });
    const userId = claims(first.cookies.blok_session!).sub;
    const d = db();
    d.run("INSERT INTO blok_auth_totp (user_id, secret, confirmed_at, created_at) VALUES (?, 'JBSWY3DPEHPK3PXP', 1, 1)", [userId]);
    d.close();
    const { res, cookies } = await signIn({ sub: "google-tom", email: "tom@example.com" });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: "totp_required" });
    expect(cookies.blok_session).toBeUndefined();
  }, 20_000);

  test("a code and state used once are refused the second time", async () => {
    const { to, cookie } = await start();
    const code = consent(to, { sub: "google-replay", email: "replay@example.com" });
    const state = to.searchParams.get("state")!;
    expect([302, 303]).toContain((await callback(code, state, cookie)).status);
    const replay = await callback(code, state, cookie);
    expect(replay.status).toBe(400);
    expect(await replay.json()).toMatchObject({ error: "invalid_state" });
  }, 20_000);

  test("a callback without this browser's state cookie, or with a state this app never made, is refused", async () => {
    const { to } = await start();
    const code = consent(to, { sub: "google-csrf", email: "csrf@example.com" });
    const state = to.searchParams.get("state")!;
    expect((await callback(code, state, null)).status).toBe(400);
    const other = await callback(code, state, "another-state");
    expect(other.status).toBe(400);
    expect(await other.json()).toMatchObject({ error: "invalid_state" });
    expect((await callback(code, "made-up", "made-up")).status).toBe(400);
    expect(db().query("SELECT COUNT(*) AS n FROM user_identities WHERE subject = 'google-csrf'").get()).toEqual({ n: 0 });
  }, 20_000);

  test("an unverified e-mail is refused", async () => {
    const { res } = await signIn({ sub: "google-unverified", email: "unverified@example.com", email_verified: false });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "email_not_verified" });
  }, 20_000);

  test("an id_token for another nonce or signed by another key is refused", async () => {
    expect((await signIn({ sub: "google-nonce", email: "n@example.com", nonce: "not-this-sign-in" })).res.status).toBe(401);
    const { to, cookie } = await start();
    const code = oidc.grant({
      redirectUri: to.searchParams.get("redirect_uri")!,
      challenge: to.searchParams.get("code_challenge")!,
      claims: { nonce: to.searchParams.get("nonce"), sub: "google-forged", email: "forged@example.com" },
      signWith: oidc.otherKey(),
    } as any);
    expect((await callback(code, to.searchParams.get("state")!, cookie)).status).toBe(401);
  }, 20_000);

  // The run is durable (it writes the database), so a token endpoint outage is retried in the background: the code
  // was not spent, the sign-in completes, but this browser got 202 and no cookies, and signs in again (README).
  test("while the provider's token endpoint is down the callback is retried in the background", async () => {
    oidc.script({ method: "POST", path: "/google-1/token", status: 503, times: 1 });
    const { res, cookies } = await signIn({ sub: "google-outage", email: "outage@example.com" });
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ status: "retrying" });
    expect(cookies.blok_session).toBeUndefined();
    await eventually(() => db().query("SELECT user_id FROM user_identities WHERE subject = 'google-outage'").get(), 30_000);
    expect(oidc.requestsTo("/google-1/token", "POST").length).toBeGreaterThanOrEqual(2);
  }, 40_000);
});
