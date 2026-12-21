// clerk/verify-session@1: checks a Clerk session token (the __session cookie or a Bearer token from the frontend)
// against the instance's JWKS from the Backend API (cached an hour per connection): RS256 signature, exp and nbf, iss
// when the connection has publishableKey, azp when authorizedParties is given. Answers the user, session and
// organization the token names.
import { clerk, decodeJws, fail, issuerOf, keyFor, verifyRs256, type Ctx } from "../lib/client.ts";

type Input = { sessionToken: string; authorizedParties?: string[]; clockSkewSeconds?: number };

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export default async function execute(input: Input, ctx: Ctx) {
  const c = clerk(ctx);
  const iss = c.publishableKey ? issuerOf(c.publishableKey) : null;
  if (c.publishableKey && !iss) throw fail("invalid_input", "the clerk connection's publishableKey is not a pk_test_ or pk_live_ key");
  const token = String(input.sessionToken ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) throw fail("invalid_input", "sessionToken is empty");
  const jws = decodeJws(token);
  if (!jws) throw fail("invalid_signature", "the token is not a compact JWS");
  if (jws.header.alg !== "RS256") throw fail("invalid_signature", `the token's alg ${JSON.stringify(jws.header.alg)} is not RS256`);
  const key = await keyFor(c, jws.header.kid);
  if (!key) throw fail("invalid_signature", `no key ${JSON.stringify(jws.header.kid ?? null)} in the instance's JWKS`);
  if (!verifyRs256(jws, key)) throw fail("invalid_signature", "the token's signature does not match the instance's key");

  const p = jws.payload;
  const skew = input.clockSkewSeconds ?? 5;
  const now = Math.floor(Date.now() / 1000);
  if (typeof p.exp !== "number" || p.exp + skew < now) throw fail("provider_rejected", "the session token has expired");
  if (typeof p.nbf === "number" && p.nbf - skew > now) throw fail("provider_rejected", "the session token is not valid yet (nbf)");
  if (typeof p.sub !== "string" || !p.sub) throw fail("provider_rejected", "the session token has no sub");
  if (iss && p.iss !== iss) throw fail("provider_rejected", `the token's iss ${JSON.stringify(p.iss)} is not ${iss}`);
  const parties = input.authorizedParties ?? [];
  if (parties.length && p.azp !== undefined && !parties.includes(p.azp))
    throw fail("provider_rejected", `the token's azp ${JSON.stringify(p.azp)} is not one of authorizedParties`);

  // Session token v2 keeps the active organization under "o" ({id, rol, slg}); v1 as org_id, org_role, org_slug.
  const o = p.o && typeof p.o === "object" ? p.o : {};
  const out: Record<string, unknown> = { userId: p.sub, expiresAt: p.exp, claims: p };
  const opt: [string, unknown][] = [
    ["sessionId", str(p.sid)],
    ["issuer", str(p.iss)],
    ["azp", str(p.azp)],
    ["issuedAt", typeof p.iat === "number" ? p.iat : undefined],
    ["orgId", str(o.id) ?? str(p.org_id)],
    ["orgRole", str(o.rol) ?? str(p.org_role)],
    ["orgSlug", str(o.slg) ?? str(p.org_slug)],
  ];
  for (const [k, v] of opt) if (v !== undefined) out[k] = v;
  return out;
}
