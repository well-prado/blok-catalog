// oidc/refresh@1 against the fake provider.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeOidc } from "../fake/server";
import contract from "../nodes/v1/oidc/refresh/refresh.contract.json";
import execute from "../nodes/v1/oidc/refresh/refresh";
import exchange from "../nodes/v1/oidc/exchange-code/exchange-code";
import { ctx, failure, fitsContract } from "./helpers";

const fake = startFakeOidc();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.rotateRefresh(true);
});

const REDIRECT = "https://app.example.com/cb";
const fail = (p: Promise<unknown>) => failure(p, contract.errors);

async function signedIn() {
  const issuer = fake.issuer();
  const out = await exchange({ code: fake.grant({ redirectUri: REDIRECT }), redirectUri: REDIRECT }, ctx({ issuer }));
  return { issuer, refreshToken: out.tokens.refreshToken! };
}

test("new tokens, the rotated refresh token, the checked id_token's subject", async () => {
  const { issuer, refreshToken } = await signedIn();
  const out = await execute({ refreshToken, scopes: ["openid", "email"] }, ctx({ issuer }));
  fitsContract(out, contract.output);
  expect(out.subject).toBe("user-1");
  expect(out.tokens.refreshToken).not.toBe(refreshToken);
  const sent = Object.fromEntries(new URLSearchParams(String(fake.requestsTo("/*/token").at(-1)!.body)));
  expect(sent).toMatchObject({ grant_type: "refresh_token", refresh_token: refreshToken, scope: "openid email" });
  // the old one was rotated away
  expect((await fail(execute({ refreshToken }, ctx({ issuer })))).code).toBe("provider_rejected");
});

test("a provider that keeps the refresh token (Google): the given one is answered", async () => {
  const { issuer, refreshToken } = await signedIn();
  fake.rotateRefresh(false);
  expect((await execute({ refreshToken }, ctx({ issuer }))).tokens.refreshToken).toBe(refreshToken);
});

test("an unknown refresh token: provider_rejected (invalid_grant)", async () => {
  expect((await fail(execute({ refreshToken: "rt-nope" }, ctx({ issuer: fake.issuer() })))).message).toContain("invalid_grant");
});

test("errors: empty input, 429, 5xx, nothing listening", async () => {
  expect((await fail(execute({ refreshToken: "" }, ctx({ issuer: fake.issuer() })))).code).toBe("invalid_input");
  fake.script({ path: "/*/token", status: 429 });
  expect((await fail(execute({ refreshToken: "r" }, ctx({ issuer: fake.issuer() })))).code).toBe("rate_limited");
  fake.script({ path: "/*/token", status: 500 });
  expect((await fail(execute({ refreshToken: "r" }, ctx({ issuer: fake.issuer() })))).code).toBe("upstream_unavailable");
  expect((await fail(execute({ refreshToken: "r" }, ctx({ issuer: "http://127.0.0.1:9" })))).code).toBe("upstream_unavailable");
});

test("an id_token in the answer signed by another key: invalid_signature", async () => {
  const issuer = fake.issuer();
  const bad = fake.mint(issuer.split("/").pop()!, { signWith: fake.otherKey() });
  fake.script({ path: "/*/token", body: { access_token: "at", id_token: bad } });
  expect((await fail(execute({ refreshToken: "r" }, ctx({ issuer })))).code).toBe("invalid_signature");
});
