// The auth0 nodes against a fake Auth0 tenant: the client-credentials token and the Management API's users.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { CLIENT_ID, CLIENT_SECRET, DOMAIN, startFakeAuth0 } from "../fake/server";
import getUserContract from "../nodes/v1/auth0/get-user/get-user.contract.json";
import updateContract from "../nodes/v1/auth0/update-user-metadata/update-user-metadata.contract.json";
import getUser from "../nodes/v1/auth0/get-user/get-user";
import updateUserMetadata from "../nodes/v1/auth0/update-user-metadata/update-user-metadata";
import { domainOf, forgetTokens } from "../nodes/v1/auth0/lib/client";

const fake = startFakeAuth0();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.load();
  forgetTokens();
});

const conn = (over: Record<string, unknown> = {}) => ({ auth0: { domain: DOMAIN, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:user", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(contract: { errors: string[] }, p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(CLIENT_SECRET);
  expect(String(e.message)).not.toContain("mgmt-token");
  return e as Error & { code: string };
}

function fitsContract(schema: any, out: any) {
  for (const k of Object.keys(out)) expect(Object.keys(schema.properties)).toContain(k);
  for (const k of schema.required) expect(out).toHaveProperty(k);
}

test("get-user reads only (timeout retryable); update-user-metadata writes (timeout not retryable)", () => {
  expect(getUserContract.effects).toEqual([]);
  expect(getUserContract.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  expect(updateContract.effects).toEqual(["auth0.write"]);
  expect(updateContract.retryable).toEqual(["rate_limited", "upstream_unavailable"]);
});

test("a domain given as a URL is its host", () => {
  expect(domainOf("https://x.eu.auth0.com/")).toBe("x.eu.auth0.com");
});

describe("the token", () => {
  test("client credentials for the tenant's Management API audience; kept for the next call", async () => {
    await getUser({ userId: "auth0|jane" }, ctx());
    await getUser({ userId: "auth0|jane" }, ctx());
    const grants = fake.requestsTo("/oauth/token", "POST");
    expect(grants).toHaveLength(1);
    expect(grants[0]!.body).toEqual({ grant_type: "client_credentials", client_id: CLIENT_ID, client_secret: CLIENT_SECRET, audience: `https://${DOMAIN}/api/v2/` });
    expect(fake.requestsTo("/api/v2/users/*")[0]!.headers.get("authorization")).toBe("Bearer mgmt-token-1");
  });

  test("a token about to expire is renewed", async () => {
    const short = startFakeAuth0(30); // under the minute kept in reserve
    try {
      const c = ctx({ connections: conn({ apiBase: short.url }) });
      await getUser({ userId: "auth0|jane" }, c);
      await getUser({ userId: "auth0|jane" }, c);
      expect(short.requestsTo("/oauth/token")).toHaveLength(2);
    } finally {
      short.stop();
    }
  });

  test("a revoked token (401 from the API): a new token, the call tried once more", async () => {
    await getUser({ userId: "auth0|jane" }, ctx());
    fake.revokeAll();
    const out = await getUser({ userId: "auth0|jane" }, ctx());
    expect(out.userId).toBe("auth0|jane");
    expect(fake.requestsTo("/oauth/token")).toHaveLength(2);
  });

  test("wrong client credentials: unauthorized in Auth0's words", async () => {
    const e = await failure(getUserContract, getUser({ userId: "auth0|jane" }, ctx({ connections: conn({ clientSecret: "nope-secret" }) })));
    expect(e).toMatchObject({ code: "unauthorized", message: "access_denied: Unauthorized" });
  });

  test("an app not authorized for the Management API (403): forbidden", async () => {
    fake.script({ path: "/oauth/token", status: 403, body: { error: "access_denied", error_description: "Client is not authorized to access the API" } });
    expect((await failure(getUserContract, getUser({ userId: "auth0|jane" }, ctx()))).code).toBe("forbidden");
  });
});

describe("auth0/get-user@1", () => {
  test("GET /api/v2/users/{id}, the id URL-encoded; camelCase", async () => {
    const out = await getUser({ userId: "auth0|jane" }, ctx());
    expect(out).toEqual({
      userId: "auth0|jane",
      email: "jane@example.com",
      emailVerified: true,
      name: "Jane Doe",
      givenName: "Jane",
      familyName: "Doe",
      nickname: "jane",
      picture: "https://s.gravatar.com/avatar/jane.png",
      blocked: false,
      createdAt: "2026-01-02T03:04:05.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      lastLogin: "2026-12-20T10:00:00.000Z",
      loginsCount: 7,
      identities: [{ provider: "auth0", connection: "Username-Password-Authentication", userId: "jane", isSocial: false }],
      userMetadata: { theme: "dark", address: { city: "Recife" } },
      appMetadata: { plan: "pro" },
    });
    fitsContract(getUserContract.output, out);
    expect(fake.requestsTo("/api/v2/users/*")[0]!.path).toBe("/api/v2/users/auth0%7Cjane");
  });

  test("an unknown user: not_found", async () => {
    const e = await failure(getUserContract, getUser({ userId: "auth0|nobody" }, ctx()));
    expect(e).toMatchObject({ code: "not_found", message: "inexistent_user: The user does not exist." });
  });
});

describe("auth0/update-user-metadata@1", () => {
  test("PATCH merges the top-level keys; null removes one; both objects answered", async () => {
    const out = await updateUserMetadata({ userId: "auth0|jane", userMetadata: { theme: null, lang: "pt-BR" }, appMetadata: { plan: "team" } }, ctx());
    expect(out).toEqual({ userId: "auth0|jane", userMetadata: { address: { city: "Recife" }, lang: "pt-BR" }, appMetadata: { plan: "team" } });
    fitsContract(updateContract.output, out);
    const patch = fake.requestsTo("/api/v2/users/*", "PATCH")[0]!;
    expect(patch.body).toEqual({ user_metadata: { theme: null, lang: "pt-BR" }, app_metadata: { plan: "team" } });
  });

  test("the same patch again leaves the same user", async () => {
    const input = { userId: "auth0|jane", appMetadata: { plan: "team" } };
    const one = await updateUserMetadata(input, ctx());
    expect(await updateUserMetadata(input, ctx())).toEqual(one);
  });

  test("only userMetadata: app_metadata is not sent", async () => {
    await updateUserMetadata({ userId: "auth0|jane", userMetadata: { lang: "en" } }, ctx());
    expect(fake.requestsTo("/api/v2/users/*", "PATCH")[0]!.body).toEqual({ user_metadata: { lang: "en" } });
  });

  test("neither metadata, or one that is not an object: invalid_input, nothing sent", async () => {
    expect((await failure(updateContract, updateUserMetadata({ userId: "auth0|jane" }, ctx()))).code).toBe("invalid_input");
    expect((await failure(updateContract, updateUserMetadata({ userId: "auth0|jane", appMetadata: [1] as any }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("an unknown user: not_found", async () => {
    expect((await failure(updateContract, updateUserMetadata({ userId: "auth0|ghost", userMetadata: { a: 1 } }, ctx()))).code).toBe("not_found");
  });

  test("a missing scope (403 insufficient_scope): forbidden", async () => {
    fake.script({ path: "/api/v2/users/*", method: "PATCH", status: 403, body: { statusCode: 403, error: "Forbidden", message: "Insufficient scope, expected any of: update:users", errorCode: "insufficient_scope" } });
    expect((await failure(updateContract, updateUserMetadata({ userId: "auth0|jane", userMetadata: { a: 1 } }, ctx()))).code).toBe("forbidden");
  });

  test("a body Auth0 refuses (400): invalid_input", async () => {
    fake.script({ path: "/api/v2/users/*", method: "PATCH", status: 400, body: { statusCode: 400, error: "Bad Request", message: "Payload validation error", errorCode: "invalid_body" } });
    expect((await failure(updateContract, updateUserMetadata({ userId: "auth0|jane", userMetadata: { a: 1 } }, ctx()))).code).toBe("invalid_input");
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["get-user", getUserContract, (c: any) => getUser({ userId: "auth0|jane" }, c)],
    ["update-user-metadata", updateContract, (c: any) => updateUserMetadata({ userId: "auth0|jane", userMetadata: { a: 1 } }, c)],
  ] as const;
  for (const [name, contract, call] of calls) {
    describe(name, () => {
      for (const f of ["domain", "clientId", "clientSecret"])
        test(`no ${f}: unauthorized, nothing sent`, async () => {
          expect((await failure(contract, call(ctx({ connections: conn({ [f]: undefined }) })))).code).toBe("unauthorized");
          expect(fake.requests).toHaveLength(0);
        });
      test("429 from the API: rate_limited", async () => {
        fake.script({ path: "/api/v2/users/*", status: 429, body: { statusCode: 429, error: "Too Many Requests", message: "Global limit has been reached", errorCode: "too_many_requests" } });
        expect((await failure(contract, call(ctx()))).code).toBe("rate_limited");
      });
      test("429 from the token endpoint: rate_limited", async () => {
        fake.script({ path: "/oauth/token", status: 429, body: { error: "too_many_requests", error_description: "Rate limit" } });
        expect((await failure(contract, call(ctx()))).code).toBe("rate_limited");
      });
      test("a 5xx: upstream_unavailable", async () => {
        fake.script({ path: "/api/v2/users/*", status: 503 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("a dropped connection: upstream_unavailable", async () => {
        fake.script({ path: "/oauth/token", drop: true, times: 2 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("no answer in time: timeout", async () => {
        const real = globalThis.fetch;
        globalThis.fetch = (async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        }) as any;
        try {
          expect((await failure(contract, call(ctx()))).code).toBe("timeout");
        } finally {
          globalThis.fetch = real;
        }
      });
    });
  }
});
