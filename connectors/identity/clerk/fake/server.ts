// A fake Clerk Backend API on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL, the secret key and a session token it signed)
// Answers follow Clerk's documented shapes: `Authorization: Bearer <secret key>` on every call; GET /v1/jwks the
// instance's {keys: [RSA JWK]}; GET /v1/users/{id} a user object; errors as {errors: [{message, long_message, code}]}.
// `signSession` makes a session token the way Clerk does (RS256, kid of the instance key).
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";

export const SECRET_KEY = "sk_test_fakeclerkkey";
export const KID = "ins_fake_key_1";
// base64 of "clerk.fake.example$", as Clerk encodes the Frontend API host in a publishable key.
export const PUBLISHABLE_KEY = `pk_test_${Buffer.from("clerk.fake.example$").toString("base64")}`;
export const ISSUER = "https://clerk.fake.example";

const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });

export type User = Record<string, unknown>;

export const ADA: User = {
  object: "user",
  id: "user_ada",
  external_id: null,
  username: "ada",
  first_name: "Ada",
  last_name: "Lovelace",
  image_url: "https://img.clerk.com/ada.png",
  primary_email_address_id: "idn_2",
  primary_phone_number_id: null,
  email_addresses: [
    { id: "idn_1", email_address: "old@example.com", verification: { status: "unverified" } },
    { id: "idn_2", email_address: "ada@example.com", verification: { status: "verified" } },
  ],
  phone_numbers: [],
  public_metadata: { plan: "pro" },
  private_metadata: { stripeCustomer: "cus_1" },
  unsafe_metadata: {},
  banned: false,
  locked: false,
  created_at: 1700000000000,
  last_sign_in_at: 1700000500000,
};

const err = (status: number, code: string, message: string) =>
  Response.json({ errors: [{ code, message, long_message: message }] }, { status });

export function startFakeClerk() {
  let current = { kid: KID, ...pair() };
  const users = new Map<string, User>([["user_ada", ADA]]);
  const jwk = () => ({ ...(current.publicKey.export({ format: "jwk" }) as object), kid: current.kid, alg: "RS256", use: "sig" });

  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${SECRET_KEY}`)
      return err(401, "authentication_invalid", "The provided secret key is invalid.");
    if (req.method === "GET" && req.path === "/v1/jwks") return Response.json({ keys: [jwk()] });
    const m = /^\/v1\/users\/([^/]+)$/.exec(req.path);
    if (req.method === "GET" && m) {
      const u = users.get(decodeURIComponent(m[1]!));
      return u ? Response.json(u) : err(404, "resource_not_found", "not found");
    }
    return err(404, "resource_not_found", "not found");
  });

  // A session token as Clerk signs one; `key` signs with another key (a forged token).
  function signSession(claims: Record<string, unknown>, opts: { kid?: string; key?: KeyObject; alg?: string } = {}) {
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: opts.alg ?? "RS256", kid: opts.kid ?? current.kid, typ: "JWT" };
    const payload = { iss: ISSUER, sub: "user_ada", sid: "sess_1", iat: now, nbf: now - 10, exp: now + 60, ...claims };
    const input = `${Buffer.from(JSON.stringify(header)).toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
    return `${input}.${sign("sha256", Buffer.from(input), opts.key ?? current.privateKey).toString("base64url")}`;
  }

  // Clerk rotates the instance key: the old kid leaves the JWKS.
  const rotate = (kid: string) => void (current = { kid, ...pair() });

  return { ...fake, users, signSession, rotate, otherKey: () => pair().privateKey };
}

if (import.meta.main) {
  const fake = startFakeClerk();
  console.log(`fake Clerk on ${fake.url}  (secretKey: ${SECRET_KEY}, publishableKey: ${PUBLISHABLE_KEY})`);
  console.log(`a session token: ${fake.signSession({ exp: Math.floor(Date.now() / 1000) + 3600 })}`);
}
