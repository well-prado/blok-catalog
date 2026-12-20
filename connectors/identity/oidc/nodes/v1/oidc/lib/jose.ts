// The little JOSE this connector needs, on node:crypto alone: PKCE S256, reading a compact JWS, checking an RS256 or
// ES256 signature against a JWK, and signing an ES256 JWT (Apple's client_secret). There is no jwt/sign in the BLOK
// core yet; when one lands, these move there.
import { createHash, createPrivateKey, createPublicKey, randomBytes, sign, verify, type KeyObject } from "node:crypto";

export const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const fromB64url = (s: string) => Buffer.from(s, "base64url");

// RFC 7636: 43 to 128 characters of [A-Za-z0-9-._~].
export const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

export function pkce(verifier?: string) {
  const codeVerifier = verifier ?? b64url(randomBytes(32)); // 43 characters
  return { codeVerifier, codeChallenge: b64url(createHash("sha256").update(codeVerifier).digest()) };
}

export type Jws = { header: any; payload: any; signingInput: string; signature: Buffer };

export function decodeJws(token: string): Jws | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(fromB64url(parts[0]!).toString("utf8"));
    const payload = JSON.parse(fromB64url(parts[1]!).toString("utf8"));
    if (!header || typeof header !== "object" || !payload || typeof payload !== "object") return null;
    return { header, payload, signingInput: `${parts[0]}.${parts[1]}`, signature: fromB64url(parts[2]!) };
  } catch {
    return null;
  }
}

export const ALGS: Record<string, { kty: string; crv?: string }> = { RS256: { kty: "RSA" }, ES256: { kty: "EC", crv: "P-256" } };

// True only when the JWK fits the header's alg and the signature checks out.
export function verifyJws(jws: Jws, jwk: any): boolean {
  const want = ALGS[jws.header.alg];
  if (!want || jwk?.kty !== want.kty || (want.crv && jwk.crv !== want.crv) || (jwk.alg && jwk.alg !== jws.header.alg)) return false;
  try {
    const key = createPublicKey({ key: jwk, format: "jwk" });
    const data = Buffer.from(jws.signingInput);
    return jws.header.alg === "ES256"
      ? verify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, jws.signature)
      : verify("sha256", data, key, jws.signature);
  } catch {
    return false;
  }
}

// A PKCS#8 key as the PEM text of a .p8 file, or as its base64 body alone.
export function privateKeyOf(text: string): KeyObject {
  const t = text.trim();
  return t.startsWith("-----")
    ? createPrivateKey(t)
    : createPrivateKey({ key: Buffer.from(t.replace(/\s+/g, ""), "base64"), format: "der", type: "pkcs8" });
}

export function signEs256(header: Record<string, unknown>, payload: Record<string, unknown>, key: KeyObject): string {
  const input = `${b64url(JSON.stringify({ ...header, alg: "ES256", typ: "JWT" }))}.${b64url(JSON.stringify(payload))}`;
  const sig = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return `${input}.${b64url(sig)}`;
}
