// oidc/exchange-code@1 against the fake provider: the code exchange, the id_token checks, Apple's client secret.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { CLIENT_ID, KEY_ID, TEAM_ID, startFakeOidc } from "../fake/server";
import contract from "../nodes/v1/oidc/exchange-code/exchange-code.contract.json";
import execute from "../nodes/v1/oidc/exchange-code/exchange-code";
import { ctx, failure, fitsContract } from "./helpers";

const fake = startFakeOidc();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const REDIRECT = "https://app.example.com/auth/callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const fail = (p: Promise<unknown>) => failure(p, contract.errors);
const form = (body: unknown) => Object.fromEntries(new URLSearchParams(String(body)));

test("trades the code (PKCE, client_secret_post), checks the RS256 id_token and answers the profile", async () => {
  const issuer = fake.issuer();
  const code = fake.grant({ redirectUri: REDIRECT, codeVerifier: VERIFIER, claims: { nonce: "n-1" } });
  const out = await execute({ code, redirectUri: REDIRECT, codeVerifier: VERIFIER, nonce: "n-1" }, ctx({ issuer }));
  fitsContract(out, contract.output);
  expect(out).toMatchObject({
    subject: "user-1",
    issuer,
    email: "ana@example.com",
    emailVerified: true,
    name: "Ana",
    picture: "https://example.com/ana.png",
    tokens: { accessToken: expect.stringMatching(/^at-/), refreshToken: expect.stringMatching(/^rt-/), expiresIn: 3600 },
  });
  expect(out.tokens.idToken!.split(".")).toHaveLength(3);
  const [sent] = fake.requestsTo("/*/token", "POST");
  expect(sent!.headers.get("content-type")).toBe("application/x-www-form-urlencoded");
  expect(form(sent!.body)).toEqual({
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT,
    code_verifier: VERIFIER,
    client_id: CLIENT_ID,
    client_secret: "fake-client-secret",
  });
});

test("an ES256 id_token; Apple's email_verified \"true\"; no email means emailVerified false", async () => {
  const c1 = fake.grant({ redirectUri: REDIRECT, alg: "ES256", claims: { email_verified: "true", name: undefined, picture: undefined } });
  const out = await execute({ code: c1, redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() }));
  expect(out).toMatchObject({ emailVerified: true, email: "ana@example.com" });
  expect(out).not.toHaveProperty("name");
  const c2 = fake.grant({ redirectUri: REDIRECT, claims: { email: undefined, email_verified: undefined } });
  const out2 = await execute({ code: c2, redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() }));
  expect(out2.emailVerified).toBe(false);
  expect(out2).not.toHaveProperty("email");
});

test("the JWKS is loaded before the code is sent and cached after", async () => {
  const issuer = fake.issuer();
  await execute({ code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT }, ctx({ issuer }));
  await execute({ code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT }, ctx({ issuer }));
  expect(fake.requests.map((r) => r.path.split("/").pop())).toEqual(["openid-configuration", "jwks", "token", "token"]);
});

test("a rotated key (a kid not in the cached JWKS) reloads the JWKS once", async () => {
  const issuer = fake.issuer();
  await execute({ code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT }, ctx({ issuer }));
  fake.addKey("rsa2");
  const out = await execute({ code: fake.grant({ redirectUri: REDIRECT, kid: "rsa2" }), redirectUri: REDIRECT }, ctx({ issuer }));
  expect(out.subject).toBe("user-1");
  expect(fake.requestsTo("/*/jwks")).toHaveLength(2);
});

test("explicit tokenEndpoint and jwksUri skip discovery", async () => {
  const issuer = fake.issuer();
  const out = await execute(
    { code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT },
    ctx({ issuer, tokenEndpoint: `${issuer}/token`, jwksUri: `${issuer}/jwks` }),
  );
  expect(out.subject).toBe("user-1");
  expect(fake.requestsTo("/*/.well-known/openid-configuration")).toHaveLength(0);
});

test("Microsoft multi-tenant: the {tenantid} issuer takes the token's tid", async () => {
  const issuer = `${fake.url}/ms-common/v2.0`;
  const code = fake.grant({ redirectUri: REDIRECT, claims: { tid: "9188040d-6c67" } });
  const out = await execute({ code, redirectUri: REDIRECT }, ctx({ issuer }));
  expect(out.issuer).toBe(`${fake.url}/9188040d-6c67/v2.0`);
});

test("several audiences: fine when azp is the clientId", async () => {
  const code = fake.grant({ redirectUri: REDIRECT, claims: { aud: ["other", CLIENT_ID], azp: CLIENT_ID } });
  expect((await execute({ code, redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() }))).subject).toBe("user-1");
});

describe("Apple's client secret", () => {
  test("an ES256 JWT by the team's .p8 key (PEM text), made for the call", async () => {
    const apple = { issuer: fake.issuer("apple"), clientSecret: undefined, teamId: TEAM_ID, keyId: KEY_ID, privateKey: fake.applePrivateKeyPem() };
    const out = await execute({ code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT }, ctx(apple));
    expect(out.subject).toBe("user-1");
    expect(form(fake.requestsTo("/*/token")[0]!.body).client_secret!.split(".")).toHaveLength(3);
  });

  test("the key's base64 body alone works too; a broken key is a plain error, without the key", async () => {
    const body = fake.applePrivateKeyPem().split("\n").filter((l) => l && !l.startsWith("-----")).join("");
    const apple = { issuer: fake.issuer("apple"), clientSecret: undefined, teamId: TEAM_ID, keyId: KEY_ID, privateKey: body };
    expect((await execute({ code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT }, ctx(apple))).subject).toBe("user-1");
    const e: any = await execute({ code: "c", redirectUri: REDIRECT }, ctx({ ...apple, privateKey: "bm90IGEga2V5" })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(e.message).not.toContain("bm90IGEga2V5");
  });

  test("a wrong keyId: the provider refuses the client, unauthorized", async () => {
    const apple = { issuer: fake.issuer("apple"), clientSecret: undefined, teamId: TEAM_ID, keyId: "OTHER", privateKey: fake.applePrivateKeyPem() };
    expect((await fail(execute({ code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT }, ctx(apple)))).code).toBe("unauthorized");
  });
});

describe("the token endpoint's errors", () => {
  test("an unknown or used code: provider_rejected (invalid_grant), in the provider's words", async () => {
    const issuer = fake.issuer();
    const code = fake.grant({ redirectUri: REDIRECT });
    await execute({ code, redirectUri: REDIRECT }, ctx({ issuer }));
    const e = await fail(execute({ code, redirectUri: REDIRECT }, ctx({ issuer })));
    expect(e).toMatchObject({ code: "provider_rejected", message: "invalid_grant: The authorization code is invalid or has expired." });
  });

  test("a wrong codeVerifier: provider_rejected", async () => {
    const code = fake.grant({ redirectUri: REDIRECT, codeVerifier: VERIFIER });
    const e = await fail(execute({ code, redirectUri: REDIRECT, codeVerifier: "x".repeat(43) }, ctx({ issuer: fake.issuer() })));
    expect(e).toMatchObject({ code: "provider_rejected", message: "invalid_grant: PKCE verification failed." });
  });

  test("a wrong client secret: unauthorized (invalid_client), the secret not in the message", async () => {
    const code = fake.grant({ redirectUri: REDIRECT });
    const e = await fail(execute({ code, redirectUri: REDIRECT }, ctx({ issuer: fake.issuer(), clientSecret: "wrong-secret" })));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-secret");
  });

  test("other OAuth errors: invalid_request invalid_input, unauthorized_client forbidden", async () => {
    fake.script({ path: "/*/token", status: 400, body: { error: "invalid_request", error_description: "Missing parameter: code_verifier." } });
    expect((await fail(execute({ code: "c", redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() })))).code).toBe("invalid_input");
    fake.script({ path: "/*/token", status: 400, body: { error: "unauthorized_client" } });
    expect((await fail(execute({ code: "c", redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() })))).code).toBe("forbidden");
  });

  test("429 rate_limited; 5xx and a dropped connection upstream_unavailable", async () => {
    fake.script({ path: "/*/token", status: 429 });
    expect((await fail(execute({ code: "c", redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() })))).code).toBe("rate_limited");
    fake.script({ path: "/*/token", status: 502 });
    expect((await fail(execute({ code: "c", redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() })))).code).toBe("upstream_unavailable");
    fake.script({ path: "/*/token", drop: true });
    expect((await fail(execute({ code: "c", redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() })))).code).toBe("upstream_unavailable");
  });

  test("discovery or JWKS down: upstream_unavailable, and the code is never sent", async () => {
    fake.script({ path: "/*/.well-known/openid-configuration", status: 503 });
    expect((await fail(execute({ code: "c", redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() })))).code).toBe("upstream_unavailable");
    fake.script({ path: "/*/jwks", status: 503 });
    expect((await fail(execute({ code: "c", redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() })))).code).toBe("upstream_unavailable");
    expect(fake.requestsTo("/*/token")).toHaveLength(0);
  });

  test("no id_token in the answer: provider_rejected", async () => {
    const code = fake.grant({ redirectUri: REDIRECT, idToken: false });
    expect((await fail(execute({ code, redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() })))).code).toBe("provider_rejected");
  });
});

describe("the id_token's checks", () => {
  const exchange = async (g: Parameters<typeof fake.grant>[0], nonce?: string) =>
    fail(execute({ code: fake.grant(g), redirectUri: REDIRECT, nonce }, ctx({ issuer: fake.issuer() })));

  test("signed by a key that is not the issuer's: invalid_signature", async () => {
    expect((await exchange({ redirectUri: REDIRECT, signWith: fake.otherKey() })).code).toBe("invalid_signature");
  });

  test("a kid the JWKS does not have, even after reloading it: invalid_signature", async () => {
    expect((await exchange({ redirectUri: REDIRECT, kid: "gone" })).code).toBe("invalid_signature");
  });

  test("an ES256 header over an RSA kid: invalid_signature", async () => {
    expect((await exchange({ redirectUri: REDIRECT, alg: "ES256", kid: "rsa1" })).code).toBe("invalid_signature");
  });

  test("alg none or HS256: invalid_signature", async () => {
    const issuer = fake.issuer();
    for (const alg of ["none", "HS256"]) {
      const head = Buffer.from(JSON.stringify({ alg, kid: "rsa1" })).toString("base64url");
      const body = Buffer.from(JSON.stringify({ iss: issuer, aud: CLIENT_ID, sub: "x", exp: 9e9 })).toString("base64url");
      fake.script({ path: "/*/token", body: { access_token: "at", id_token: `${head}.${body}.` } });
      expect((await fail(execute({ code: "c", redirectUri: REDIRECT }, ctx({ issuer })))).code).toBe("invalid_signature");
    }
  });

  test("a wrong iss, aud, azp, an expired token, a wrong nonce: provider_rejected", async () => {
    for (const claims of [{ iss: "https://evil.example.com" }, { aud: "someone-else" }, { aud: ["other", CLIENT_ID], azp: "other" }, { exp: Math.floor(Date.now() / 1000) - 120 }]) {
      expect((await exchange({ redirectUri: REDIRECT, claims })).code).toBe("provider_rejected");
    }
    const e = await exchange({ redirectUri: REDIRECT, claims: { nonce: "n-1" } }, "n-2");
    expect(e).toMatchObject({ code: "provider_rejected", message: "the id_token's nonce is not the one sent" });
  });
});

test("invalid_input before any request: an empty code, a relative redirectUri", async () => {
  expect((await fail(execute({ code: "", redirectUri: REDIRECT }, ctx({ issuer: fake.issuer() })))).code).toBe("invalid_input");
  expect((await fail(execute({ code: "c", redirectUri: "callback" }, ctx({ issuer: fake.issuer() })))).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});
