// A fake OpenID Connect provider on the shared fake-http kit: discovery, JWKS and a token endpoint (authorization_code
// with PKCE, refresh_token), for this connector's tests. Every issuer is a path under the fake (`${url}/<tenant>`), so
// each test gets its own and the nodes' discovery/JWKS cache never leaks between tests. The tenant "ms-common" answers
// Microsoft's multi-tenant discovery (issuer with {tenantid}).
// The signing keys are made when the fake starts (generateKeyPairSync): no key is ever written in this repository.
// Run alone: bun fake/server.ts
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify, type KeyObject } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";

export const CLIENT_ID = "fake-client";
export const CLIENT_SECRET = "fake-client-secret";
export const TEAM_ID = "TEAM123456";
export const KEY_ID = "APPLEKEY01";

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

type Grant = {
  claims: Record<string, unknown>; // the id_token's claims, over the defaults
  challenge?: string;
  redirectUri: string;
  alg?: "RS256" | "ES256";
  kid?: string; // the header's kid (default: the key's)
  signWith?: KeyObject; // sign with another key than the published one
  idToken?: false; // answer no id_token
  used?: boolean;
};

export function startFakeOidc() {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const apple = generateKeyPairSync("ec", { namedCurve: "P-256" }); // the team's .p8 key
  const jwk = (k: KeyObject, kid: string, alg: string) => ({ ...k.export({ format: "jwk" }), kid, alg, use: "sig" });
  const keys: Record<string, { priv: KeyObject; jwk: any }> = {
    rsa1: { priv: rsa.privateKey, jwk: jwk(rsa.publicKey, "rsa1", "RS256") },
    ec1: { priv: ec.privateKey, jwk: jwk(ec.publicKey, "ec1", "ES256") },
  };
  const grants = new Map<string, Grant>();
  const refreshes = new Map<string, { tenant: string; claims: Record<string, unknown> }>();
  let rotateRefresh = true;
  let n = 0;

  const issuerOf = (tenant: string) => (tenant === "ms-common" ? `${fake.url}/{tenantid}/v2.0` : `${fake.url}/${tenant}`);
  const tokenIss = (tenant: string, claims: Record<string, unknown>) =>
    tenant === "ms-common" ? `${fake.url}/${claims.tid}/v2.0` : `${fake.url}/${tenant}`;

  function mint(tenant: string, g: Partial<Grant>) {
    const now = Math.floor(Date.now() / 1000);
    const alg = g.alg ?? "RS256";
    const kid = g.kid ?? (alg === "RS256" ? "rsa1" : "ec1");
    const base: Record<string, unknown> = { aud: CLIENT_ID, sub: "user-1", iat: now, exp: now + 3600, email: "ana@example.com", email_verified: true, name: "Ana", picture: "https://example.com/ana.png" };
    const claims = { ...base, ...g.claims };
    if (!("iss" in (g.claims ?? {}))) claims.iss = tokenIss(tenant, claims);
    const input = `${b64url(JSON.stringify({ alg, kid, typ: "JWT" }))}.${b64url(JSON.stringify(claims))}`;
    const key = g.signWith ?? keys[kid]?.priv ?? keys[alg === "RS256" ? "rsa1" : "ec1"]!.priv;
    const sig = alg === "ES256" ? sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" }) : sign("sha256", Buffer.from(input), key);
    return `${input}.${b64url(sig)}`;
  }

  const oauthError = (status: number, error: string, description: string) =>
    Response.json({ error, error_description: description }, { status });

  // Apple: the client_secret is an ES256 JWT by the team's key.
  function clientOk(form: URLSearchParams, tenant: string) {
    if (form.get("client_id") !== CLIENT_ID) return false;
    const secret = form.get("client_secret") ?? "";
    if (!tenant.startsWith("apple")) return secret === CLIENT_SECRET || (secret === "" && tenant.startsWith("public"));
    const [h, p, s] = secret.split(".");
    if (!h || !p || !s) return false;
    const header = JSON.parse(Buffer.from(h, "base64url").toString());
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    const good = verify("sha256", Buffer.from(`${h}.${p}`), { key: apple.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"));
    return good && header.alg === "ES256" && header.kid === KEY_ID && claims.iss === TEAM_ID && claims.sub === CLIENT_ID &&
      claims.aud === `${fake.url}/${tenant}` && claims.exp > Date.now() / 1000;
  }

  function token(tenant: string, form: URLSearchParams) {
    if (!clientOk(form, tenant)) return oauthError(401, "invalid_client", "Client authentication failed.");
    const type = form.get("grant_type");
    if (type === "authorization_code") {
      const g = grants.get(form.get("code") ?? "");
      if (!g || g.used) return oauthError(400, "invalid_grant", "The authorization code is invalid or has expired.");
      if (g.redirectUri !== form.get("redirect_uri")) return oauthError(400, "invalid_grant", "redirect_uri does not match.");
      const verifier = form.get("code_verifier");
      if (g.challenge && (!verifier || b64url(createHash("sha256").update(verifier).digest()) !== g.challenge))
        return oauthError(400, "invalid_grant", "PKCE verification failed.");
      g.used = true;
      const refresh = `rt-${++n}`;
      refreshes.set(refresh, { tenant, claims: g.claims });
      return Response.json({
        access_token: `at-${n}`, token_type: "Bearer", expires_in: 3600, refresh_token: refresh,
        ...(g.idToken === false ? {} : { id_token: mint(tenant, g) }),
      });
    }
    if (type === "refresh_token") {
      const r = refreshes.get(form.get("refresh_token") ?? "");
      if (!r || r.tenant !== tenant) return oauthError(400, "invalid_grant", "The refresh token is invalid or revoked.");
      const out: Record<string, unknown> = { access_token: `at-${++n}`, token_type: "Bearer", expires_in: 3600, id_token: mint(tenant, { claims: r.claims }) };
      if (rotateRefresh) {
        refreshes.delete(form.get("refresh_token")!);
        out.refresh_token = `rt-${n}`;
        refreshes.set(`rt-${n}`, r);
      }
      return Response.json(out);
    }
    return oauthError(400, "unsupported_grant_type", `grant_type ${type} is not supported.`);
  }

  const fake = startFakeHttp((req) => {
    const m = /^\/([^/]+)(\/v2\.0)?(\/.*)$/.exec(req.path);
    if (!m) return new Response("not found", { status: 404 });
    const [, tenant, , rest] = m;
    const iss = issuerOf(tenant!);
    const base = `${fake.url}/${tenant}${m[2] ?? ""}`;
    if (req.method === "GET" && rest === "/.well-known/openid-configuration")
      return Response.json({
        issuer: iss,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        jwks_uri: `${base}/jwks`,
        response_types_supported: ["code"],
        id_token_signing_alg_values_supported: ["RS256", "ES256"],
      });
    if (req.method === "GET" && rest === "/jwks") return Response.json({ keys: Object.values(keys).map((k) => k.jwk) });
    if (req.method === "POST" && rest === "/token") return token(tenant!, new URLSearchParams(String(req.body ?? "")));
    return new Response("not found", { status: 404 });
  });

  let tenants = 0;
  return {
    ...fake,
    // A fresh issuer (its own discovery and JWKS cache entries): `${url}/<prefix>-<n>`.
    issuer: (prefix = "t") => `${fake.url}/${prefix}-${++tenants}`,
    // A code the token endpoint will take once.
    grant: (g: Partial<Grant> & { redirectUri: string; codeVerifier?: string }) => {
      const code = `code-${b64url(randomBytes(6))}`;
      const challenge = g.codeVerifier ? b64url(createHash("sha256").update(g.codeVerifier).digest()) : g.challenge;
      grants.set(code, { claims: {}, ...g, challenge });
      return code;
    },
    mint,
    // A new signing key published from now on (a rotation).
    addKey: (kid: string) => {
      const k = generateKeyPairSync("rsa", { modulusLength: 2048 });
      keys[kid] = { priv: k.privateKey, jwk: jwk(k.publicKey, kid, "RS256") };
    },
    otherKey: () => generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey,
    rotateRefresh: (on: boolean) => void (rotateRefresh = on),
    // The team's .p8 key as its PEM text, made now: the Apple connection's privateKey.
    applePrivateKeyPem: () => String(apple.privateKey.export({ format: "pem", type: "pkcs8" })),
    applePublicKey: () => createPublicKey(apple.privateKey),
  };
}

if (import.meta.main) {
  const fake = startFakeOidc();
  console.log(`fake OIDC provider on ${fake.url}: issuer ${fake.issuer()} (clientId ${CLIENT_ID}, clientSecret ${CLIENT_SECRET})`);
}
