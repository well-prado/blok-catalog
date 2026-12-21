// The clerk nodes against the fake Clerk Backend API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { ADA, ISSUER, KID, PUBLISHABLE_KEY, SECRET_KEY, startFakeClerk } from "../fake/server";
import verifyContract from "../nodes/v1/clerk/verify-session/verify-session.contract.json";
import getUserContract from "../nodes/v1/clerk/get-user/get-user.contract.json";
import verifySession from "../nodes/v1/clerk/verify-session/verify-session";
import getUser from "../nodes/v1/clerk/get-user/get-user";
import { forgetJwks, issuerOf } from "../nodes/v1/clerk/lib/client";

const fake = startFakeClerk();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  forgetJwks();
});

const conn = (over: Record<string, unknown> = {}) => ({ clerk: { secretKey: SECRET_KEY, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:auth", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const now = () => Math.floor(Date.now() / 1000);

async function failure(contract: { errors: string[] }, p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(SECRET_KEY);
  return e as Error & { code: string };
}

function fitsContract(schema: any, out: any) {
  for (const k of Object.keys(out)) expect(Object.keys(schema.properties)).toContain(k);
  for (const k of schema.required) expect(out).toHaveProperty(k);
}

test("reads only; rate_limited, upstream_unavailable and timeout are retryable", () => {
  for (const c of [verifyContract, getUserContract]) {
    expect(c.effects).toEqual([]);
    expect(c.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  }
});

test("a publishable key names the instance's issuer", () => {
  expect(issuerOf(PUBLISHABLE_KEY)).toBe(ISSUER);
  expect(issuerOf("sk_test_x")).toBeNull();
});

describe("clerk/verify-session@1", () => {
  test("a valid token: the user, session and every claim; the JWKS is fetched with the secret key, once", async () => {
    const token = fake.signSession({ azp: "https://app.example.com", role: "admin" });
    const out: any = await verifySession({ sessionToken: token }, ctx());
    expect(out).toMatchObject({ userId: "user_ada", sessionId: "sess_1", issuer: ISSUER, azp: "https://app.example.com" });
    expect(out.claims.role).toBe("admin");
    fitsContract(verifyContract.output, out);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({ method: "GET", path: "/v1/jwks" });
    expect(fake.requests[0]!.headers.get("authorization")).toBe(`Bearer ${SECRET_KEY}`);
    await verifySession({ sessionToken: `Bearer ${token}` }, ctx());
    expect(fake.requests).toHaveLength(1); // cached
  });

  test("the organization from a v2 token (o.id/rol/slg) and a v1 token (org_id/org_role/org_slug)", async () => {
    const v2: any = await verifySession({ sessionToken: fake.signSession({ v: 2, o: { id: "org_1", rol: "admin", slg: "acme" } }) }, ctx());
    expect(v2).toMatchObject({ orgId: "org_1", orgRole: "admin", orgSlug: "acme" });
    const v1: any = await verifySession({ sessionToken: fake.signSession({ org_id: "org_2", org_role: "org:member", org_slug: "beta" }) }, ctx());
    expect(v1).toMatchObject({ orgId: "org_2", orgRole: "org:member", orgSlug: "beta" });
  });

  test("a token signed by another key: invalid_signature", async () => {
    const e = await failure(verifyContract, verifySession({ sessionToken: fake.signSession({}, { key: fake.otherKey() }) }, ctx()));
    expect(e.code).toBe("invalid_signature");
  });

  test("a tampered payload: invalid_signature", async () => {
    const [h, , s] = fake.signSession({}).split(".");
    const forged = `${h}.${Buffer.from(JSON.stringify({ sub: "user_admin", exp: now() + 60 })).toString("base64url")}.${s}`;
    expect((await failure(verifyContract, verifySession({ sessionToken: forged }, ctx()))).code).toBe("invalid_signature");
  });

  test("an unknown kid refetches the JWKS once (a rotated key); still unknown: invalid_signature", async () => {
    await verifySession({ sessionToken: fake.signSession({}) }, ctx());
    fake.rotate("ins_fake_key_2");
    // Within a minute of the last fetch the cache is trusted: no refetch storm from random kids.
    expect((await failure(verifyContract, verifySession({ sessionToken: fake.signSession({}) }, ctx()))).code).toBe("invalid_signature");
    expect(fake.requests).toHaveLength(1);
    forgetJwks();
    const out: any = await verifySession({ sessionToken: fake.signSession({}) }, ctx());
    expect(out.userId).toBe("user_ada");
    const e = await failure(verifyContract, verifySession({ sessionToken: fake.signSession({}, { kid: KID }) }, ctx()));
    expect(e.code).toBe("invalid_signature");
  });

  test("expired, not yet valid: provider_rejected; clockSkewSeconds widens the window", async () => {
    const expired = fake.signSession({ exp: now() - 30 });
    expect((await failure(verifyContract, verifySession({ sessionToken: expired }, ctx()))).message).toContain("expired");
    expect((await verifySession({ sessionToken: expired, clockSkewSeconds: 60 }, ctx())).userId).toBe("user_ada");
    const early = fake.signSession({ nbf: now() + 120 });
    const e = await failure(verifyContract, verifySession({ sessionToken: early }, ctx()));
    expect(e).toMatchObject({ code: "provider_rejected" });
  });

  test("with publishableKey, a token of another instance (iss) is provider_rejected", async () => {
    const c = ctx({ connections: conn({ publishableKey: PUBLISHABLE_KEY }) });
    expect((await verifySession({ sessionToken: fake.signSession({}) }, c)).userId).toBe("user_ada");
    const e = await failure(verifyContract, verifySession({ sessionToken: fake.signSession({ iss: "https://evil.example" }) }, c));
    expect(e.code).toBe("provider_rejected");
  });

  test("authorizedParties: another azp is provider_rejected", async () => {
    const token = fake.signSession({ azp: "https://evil.example" });
    const e = await failure(verifyContract, verifySession({ sessionToken: token, authorizedParties: ["https://app.example.com"] }, ctx()));
    expect(e.code).toBe("provider_rejected");
    expect((await verifySession({ sessionToken: token }, ctx())).userId).toBe("user_ada");
  });

  test("an empty token: invalid_input; not a JWT or not RS256: invalid_signature, nothing sent", async () => {
    expect((await failure(verifyContract, verifySession({ sessionToken: " " }, ctx()))).code).toBe("invalid_input");
    expect((await failure(verifyContract, verifySession({ sessionToken: "a.b" }, ctx()))).code).toBe("invalid_signature");
    expect((await failure(verifyContract, verifySession({ sessionToken: fake.signSession({}, { alg: "HS256" }) }, ctx()))).code).toBe("invalid_signature");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("clerk/get-user@1", () => {
  test("GET /v1/users/{id}: camelCase, verified flags, the primary e-mail picked out", async () => {
    const out = await getUser({ userId: "user_ada" }, ctx());
    expect(out).toEqual({
      id: "user_ada",
      username: "ada",
      firstName: "Ada",
      lastName: "Lovelace",
      imageUrl: "https://img.clerk.com/ada.png",
      primaryEmail: "ada@example.com",
      emails: [
        { id: "idn_1", email: "old@example.com", verified: false },
        { id: "idn_2", email: "ada@example.com", verified: true },
      ],
      phones: [],
      banned: false,
      locked: false,
      createdAt: 1700000000000,
      lastSignInAt: 1700000500000,
      publicMetadata: { plan: "pro" },
      privateMetadata: { stripeCustomer: "cus_1" },
      unsafeMetadata: {},
    });
    fitsContract(getUserContract.output, out);
    expect(fake.requests[0]).toMatchObject({ method: "GET", path: "/v1/users/user_ada" });
    expect(ADA.id).toBe("user_ada");
  });

  test("an unknown user: not_found", async () => {
    expect((await failure(getUserContract, getUser({ userId: "user_nobody" }, ctx()))).code).toBe("not_found");
  });

  test("a user id with a slash: invalid_input, nothing sent", async () => {
    expect((await failure(getUserContract, getUser({ userId: "../jwks" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["verify-session", verifyContract, (c: any) => verifySession({ sessionToken: fake.signSession({}) }, c)],
    ["get-user", getUserContract, (c: any) => getUser({ userId: "user_ada" }, c)],
  ] as const;
  for (const [name, contract, call] of calls) {
    describe(name, () => {
      test("no secretKey: unauthorized, nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ secretKey: undefined }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("a wrong secret key (401): unauthorized in Clerk's words, without the key", async () => {
        const e = await failure(contract, call(ctx({ connections: conn({ secretKey: "sk_test_wrong123" }) })));
        expect(e.code).toBe("unauthorized");
        expect(e.message).toContain("authentication_invalid");
        expect(e.message).not.toContain("sk_test_wrong123");
      });
      for (const [status, code] of [[403, "forbidden"], [422, "invalid_input"], [429, "rate_limited"], [502, "upstream_unavailable"]] as const)
        test(`${status}: ${code}`, async () => {
          fake.script({ path: name === "get-user" ? "/v1/users/*" : "/v1/jwks", status, body: { errors: [{ code: "x", message: "said" }] } });
          expect((await failure(contract, call(ctx()))).code).toBe(code);
        });
      test("a dropped connection: upstream_unavailable", async () => {
        fake.script({ path: name === "get-user" ? "/v1/users/*" : "/v1/jwks", drop: true, times: 2 });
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
