// github-oauth/authorize-url@1 and github-oauth/exchange-code@1 against the fake GitHub.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { CLIENT_ID, CLIENT_SECRET, OCTOCAT, startFakeGitHub } from "../fake/server";
import authorizeContract from "../nodes/v1/github-oauth/authorize-url/authorize-url.contract.json";
import authorize from "../nodes/v1/github-oauth/authorize-url/authorize-url";
import contract from "../nodes/v1/github-oauth/exchange-code/exchange-code.contract.json";
import execute from "../nodes/v1/github-oauth/exchange-code/exchange-code";

const fake = startFakeGitHub();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const REDIRECT = "https://app.example.com/auth/github/callback";
const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:login",
  attempt: 1,
  stepStarts: 1,
  connections: { "github-oauth": { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, webBase: fake.url, apiBase: fake.url, ...over } },
});

async function failure(p: Promise<unknown>, errors: string[] = contract.errors) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(errors).toContain(e.code);
  expect(String(e.message)).not.toContain(CLIENT_SECRET);
  return e as Error & { code: string };
}

function fitsContract(out: object, output: any) {
  for (const k of Object.keys(out)) expect(Object.keys(output.properties)).toContain(k);
  for (const k of output.required) expect(out).toHaveProperty(k);
}

describe("authorize-url", () => {
  test("a URL at webBase with PKCE S256, made without a request", async () => {
    const out = await authorize({ redirectUri: REDIRECT, state: "st", prompt: "select_account" }, ctx());
    fitsContract(out, authorizeContract.output);
    const url = new URL(out.url);
    expect(`${url.origin}${url.pathname}`).toBe(`${fake.url}/login/oauth/authorize`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      scope: "read:user user:email",
      state: "st",
      code_challenge: out.codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    expect(out.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(fake.requests).toHaveLength(0);
  });

  test("invalid_input; no clientId is a plain error", async () => {
    expect((await failure(authorize({ redirectUri: "cb", state: "s" }, ctx()), authorizeContract.errors)).code).toBe("invalid_input");
    expect((await failure(authorize({ redirectUri: REDIRECT, state: "" }, ctx()), authorizeContract.errors)).code).toBe("invalid_input");
    const e: any = await authorize({ redirectUri: REDIRECT, state: "s" }, ctx({ clientId: "" })).catch((e) => e);
    expect(e.code).toBeUndefined();
  });
});

describe("exchange-code", () => {
  test("trades the code with PKCE, reads the user and picks the primary verified e-mail", async () => {
    const { codeVerifier } = await authorize({ redirectUri: REDIRECT, state: "s" }, ctx());
    const code = fake.grant({ redirectUri: REDIRECT, codeVerifier });
    const out = await execute({ code, redirectUri: REDIRECT, codeVerifier }, ctx());
    fitsContract(out, contract.output);
    expect(out).toEqual({
      subject: "583231",
      login: "octocat",
      email: "octo@example.com",
      emailVerified: true,
      name: "The Octocat",
      picture: OCTOCAT.avatar_url,
      scopes: ["read:user", "user:email"],
      tokens: { accessToken: expect.stringMatching(/^gho_fake/) },
    });
    const [post] = fake.requestsTo("/login/oauth/access_token", "POST");
    expect(post!.headers.get("accept")).toBe("application/json");
    expect(Object.fromEntries(new URLSearchParams(String(post!.body)))).toEqual({
      client_id: CLIENT_ID, client_secret: CLIENT_SECRET, code, redirect_uri: REDIRECT, code_verifier: codeVerifier,
    });
    const [user] = fake.requestsTo("/user");
    expect(user!.headers.get("authorization")).toBe(`Bearer ${out.tokens.accessToken}`);
    expect(user!.headers.get("user-agent")).toBeTruthy();
  });

  test("no primary verified: the first verified one; none verified: the public e-mail, unverified", async () => {
    const c1 = fake.grant({ redirectUri: REDIRECT, emails: [{ email: "a@x.com", primary: true, verified: false }, { email: "b@x.com", primary: false, verified: true }] });
    expect(await execute({ code: c1, redirectUri: REDIRECT }, ctx())).toMatchObject({ email: "b@x.com", emailVerified: true });
    const c2 = fake.grant({ redirectUri: REDIRECT, emails: [{ email: "a@x.com", primary: true, verified: false }] });
    expect(await execute({ code: c2, redirectUri: REDIRECT }, ctx())).toMatchObject({ email: OCTOCAT.email, emailVerified: false });
  });

  test("without user:email (/user/emails 403 or 404): the public e-mail, unverified; none at all: no email", async () => {
    const c1 = fake.grant({ redirectUri: REDIRECT, emails: 403, scope: "" });
    const out = await execute({ code: c1, redirectUri: REDIRECT }, ctx());
    expect(out).toMatchObject({ email: OCTOCAT.email, emailVerified: false, scopes: [] });
    const c2 = fake.grant({ redirectUri: REDIRECT, emails: 404, user: { email: null, name: null } });
    const out2 = await execute({ code: c2, redirectUri: REDIRECT }, ctx());
    expect(out2).not.toHaveProperty("email");
    expect(out2).not.toHaveProperty("name");
    expect(out2.emailVerified).toBe(false);
  });

  test("a GitHub App with expiring tokens: refreshToken and expiresIn", async () => {
    const code = fake.grant({ redirectUri: REDIRECT, expiring: true });
    expect((await execute({ code, redirectUri: REDIRECT }, ctx())).tokens).toMatchObject({ refreshToken: expect.stringMatching(/^ghr_/), expiresIn: 28800 });
  });

  describe("errors", () => {
    test("a wrong or used code (HTTP 200 with an error): provider_rejected, in GitHub's words", async () => {
      const code = fake.grant({ redirectUri: REDIRECT });
      await execute({ code, redirectUri: REDIRECT }, ctx());
      const e = await failure(execute({ code, redirectUri: REDIRECT }, ctx()));
      expect(e).toMatchObject({ code: "provider_rejected", message: "bad_verification_code: The code passed is incorrect or expired." });
    });

    test("a wrong codeVerifier: provider_rejected", async () => {
      const code = fake.grant({ redirectUri: REDIRECT, codeVerifier: "v".repeat(43) });
      expect((await failure(execute({ code, redirectUri: REDIRECT, codeVerifier: "w".repeat(43) }, ctx()))).code).toBe("provider_rejected");
    });

    test("a wrong client secret: unauthorized, the secret not in the message", async () => {
      const code = fake.grant({ redirectUri: REDIRECT });
      const e = await failure(execute({ code, redirectUri: REDIRECT }, ctx({ clientSecret: "not-the-secret" })));
      expect(e.code).toBe("unauthorized");
      expect(e.message).not.toContain("not-the-secret");
    });

    test("another redirect_uri: invalid_input", async () => {
      const code = fake.grant({ redirectUri: REDIRECT });
      expect((await failure(execute({ code, redirectUri: "https://app.example.com/other" }, ctx()))).code).toBe("invalid_input");
    });

    test("token endpoint 429 rate_limited, 5xx and a dropped connection upstream_unavailable", async () => {
      fake.script({ path: "/login/oauth/access_token", status: 429 });
      expect((await failure(execute({ code: "c", redirectUri: REDIRECT }, ctx()))).code).toBe("rate_limited");
      fake.script({ path: "/login/oauth/access_token", status: 503 });
      expect((await failure(execute({ code: "c", redirectUri: REDIRECT }, ctx()))).code).toBe("upstream_unavailable");
      fake.script({ path: "/login/oauth/access_token", drop: true });
      expect((await failure(execute({ code: "c", redirectUri: REDIRECT }, ctx()))).code).toBe("upstream_unavailable");
    });

    test("/user: 401 unauthorized, 403 forbidden, 5xx upstream_unavailable", async () => {
      const run = async (status: number, body: unknown) => {
        fake.script({ path: "/user", status, body });
        return (await failure(execute({ code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT }, ctx()))).code;
      };
      expect(await run(401, { message: "Bad credentials" })).toBe("unauthorized");
      expect(await run(403, { message: "Forbidden" })).toBe("forbidden");
      expect(await run(500, { message: "boom" })).toBe("upstream_unavailable");
    });

    test("/user/emails 429: rate_limited", async () => {
      fake.script({ path: "/user/emails", status: 429, body: { message: "API rate limit exceeded" } });
      expect((await failure(execute({ code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT }, ctx()))).code).toBe("rate_limited");
    });

    test("nothing listening: upstream_unavailable; no clientSecret: a plain error", async () => {
      expect((await failure(execute({ code: "c", redirectUri: REDIRECT }, ctx({ webBase: "http://127.0.0.1:9" })))).code).toBe("upstream_unavailable");
      const e: any = await execute({ code: "c", redirectUri: REDIRECT }, ctx({ clientSecret: undefined })).catch((e) => e);
      expect(e.code).toBeUndefined();
      expect(fake.requests).toHaveLength(0);
    });
  });
});
