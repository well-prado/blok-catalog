// oidc/authorize-url@1 against the fake provider's discovery.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { CLIENT_ID, startFakeOidc } from "../fake/server";
import contract from "../nodes/v1/oidc/authorize-url/authorize-url.contract.json";
import execute from "../nodes/v1/oidc/authorize-url/authorize-url";
import { presetIssuer } from "../nodes/v1/oidc/lib/provider";
import { ctx, failure, fitsContract } from "./helpers";

const fake = startFakeOidc();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const REDIRECT = "https://app.example.com/auth/callback";

test("discovers the authorization endpoint and makes a PKCE S256 URL with the state", async () => {
  const issuer = fake.issuer();
  const out = await execute({ redirectUri: REDIRECT, state: "st-1", nonce: "n-1" }, ctx({ issuer }));
  fitsContract(out, contract.output);
  const url = new URL(out.url);
  expect(`${url.origin}${url.pathname}`).toBe(`${issuer}/authorize`);
  expect(Object.fromEntries(url.searchParams)).toEqual({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    scope: "openid email profile",
    state: "st-1",
    code_challenge: out.codeChallenge,
    code_challenge_method: "S256",
    nonce: "n-1",
  });
  expect(out.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(out.codeChallenge).toBe(createHash("sha256").update(out.codeVerifier).digest("base64url"));
  expect(fake.requestsTo("/*/.well-known/openid-configuration")).toHaveLength(1);
});

test("a given codeVerifier gives RFC 7636's challenge; the discovery document is cached", async () => {
  const issuer = fake.issuer();
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const out = await execute({ redirectUri: REDIRECT, state: "s", codeVerifier: verifier }, ctx({ issuer }));
  expect(out).toMatchObject({ codeVerifier: verifier, codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM" });
  await execute({ redirectUri: REDIRECT, state: "s2" }, ctx({ issuer }));
  expect(fake.requests).toHaveLength(1);
});

test("openid is always asked; extra params never override the protocol's", async () => {
  const out = await execute(
    { redirectUri: REDIRECT, state: "s", scopes: ["email"], prompt: "consent", loginHint: "ana@example.com", extraParams: { access_type: "offline", state: "evil" } },
    ctx({ issuer: fake.issuer() }),
  );
  const q = new URL(out.url).searchParams;
  expect(q.get("scope")).toBe("openid email");
  expect(q.get("state")).toBe("s");
  expect(q.get("access_type")).toBe("offline");
  expect(q.get("prompt")).toBe("consent");
  expect(q.get("login_hint")).toBe("ana@example.com");
});

test("an authorizationEndpoint in the connection skips discovery", async () => {
  const out = await execute(
    { redirectUri: REDIRECT, state: "s" },
    ctx({ issuer: "http://127.0.0.1:9", authorizationEndpoint: "https://idp.example.com/oauth2/authorize?tenant=x" }),
  );
  const url = new URL(out.url);
  expect(url.host).toBe("idp.example.com");
  expect(url.searchParams.get("tenant")).toBe("x");
  expect(fake.requests).toHaveLength(0);
});

test("Apple: scopes openid email name and response_mode form_post", async () => {
  const out = await execute(
    { redirectUri: REDIRECT, state: "s" },
    ctx({ preset: "apple", authorizationEndpoint: "https://appleid.apple.com/auth/authorize" }),
  );
  const q = new URL(out.url).searchParams;
  expect(q.get("scope")).toBe("openid email name");
  expect(q.get("response_mode")).toBe("form_post");
});

test("presets name their issuers", () => {
  expect(presetIssuer({ preset: "google" })).toBe("https://accounts.google.com");
  expect(presetIssuer({ preset: "microsoft" })).toBe("https://login.microsoftonline.com/common/v2.0");
  expect(presetIssuer({ preset: "microsoft", tenant: "contoso.onmicrosoft.com" })).toBe("https://login.microsoftonline.com/contoso.onmicrosoft.com/v2.0");
  expect(presetIssuer({ preset: "apple" })).toBe("https://appleid.apple.com");
  expect(() => presetIssuer({ preset: "yahoo" })).toThrow("not google, microsoft or apple");
});

test("invalid_input: a relative redirectUri, a short codeVerifier; nothing fetched", async () => {
  const c = ctx({ issuer: fake.issuer() });
  expect((await failure(execute({ redirectUri: "/callback", state: "s" }, c), contract.errors)).code).toBe("invalid_input");
  expect((await failure(execute({ redirectUri: REDIRECT, state: "s", codeVerifier: "short" }, c), contract.errors)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("configuration mistakes are plain errors (no code)", async () => {
  for (const oidc of [{ clientId: "" }, { issuer: undefined }, { issuer: "x", teamId: "T" }]) {
    const e: any = await execute({ redirectUri: REDIRECT, state: "s" }, ctx(oidc)).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
  }
  const wrong: any = await execute({ redirectUri: REDIRECT, state: "s" }, ctx({ issuer: `${fake.url}/nowhere/x` })).catch((e) => e);
  expect(wrong.code).toBeUndefined(); // the fake answers 404: a wrong issuer
});

test("discovery: 429 rate_limited, 5xx and a dropped connection upstream_unavailable, nothing listening too", async () => {
  fake.script({ path: "/*/.well-known/openid-configuration", status: 429 });
  expect((await failure(execute({ redirectUri: REDIRECT, state: "s" }, ctx({ issuer: fake.issuer() })), contract.errors)).code).toBe("rate_limited");
  fake.script({ path: "/*/.well-known/openid-configuration", status: 503 });
  expect((await failure(execute({ redirectUri: REDIRECT, state: "s" }, ctx({ issuer: fake.issuer() })), contract.errors)).code).toBe("upstream_unavailable");
  fake.script({ path: "/*/.well-known/openid-configuration", drop: true, times: 2 });
  expect((await failure(execute({ redirectUri: REDIRECT, state: "s" }, ctx({ issuer: fake.issuer() })), contract.errors)).code).toBe("upstream_unavailable");
  expect((await failure(execute({ redirectUri: REDIRECT, state: "s" }, ctx({ issuer: "http://127.0.0.1:9" })), contract.errors)).code).toBe("upstream_unavailable");
});
