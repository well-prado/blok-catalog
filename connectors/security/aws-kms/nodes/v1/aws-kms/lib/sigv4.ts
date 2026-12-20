// AWS Signature Version 4, written out by hand on node:crypto (no SDK): the canonical request, the string to sign,
// the derived signing key and the Authorization header. Checked against AWS's published test vectors
// (tests/sigv4.test.ts). https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html
import { createHash, createHmac } from "node:crypto";

export type Credentials = { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
export type Unsigned = { method: string; url: string; headers: Record<string, string>; body: string };

const sha256 = (data: string) => createHash("sha256").update(data, "utf8").digest("hex");
const hmac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data, "utf8").digest();

// RFC 3986 encoding, as SigV4 wants it: everything but A-Z a-z 0-9 - _ . ~ is %XX (uppercase).
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export const amzDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); // 20150830T123600Z

export function signingKey(secretAccessKey: string, date: string, region: string, service: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, date), region), service), "aws4_request");
}

export function canonicalRequest(req: Unsigned): { text: string; signedHeaders: string } {
  const url = new URL(req.url);
  const path = url.pathname.split("/").map((seg) => encode(decodeURIComponent(seg))).join("/") || "/";
  const query = [...url.searchParams]
    .map(([k, v]) => [encode(k), encode(v)] as const)
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const headers = Object.entries(req.headers)
    .map(([k, v]) => [k.toLowerCase(), v.trim().replace(/\s+/g, " ")] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const signedHeaders = headers.map(([k]) => k).join(";");
  const text = [req.method, path, query, headers.map(([k, v]) => `${k}:${v}\n`).join(""), signedHeaders, sha256(req.body)].join("\n");
  return { text, signedHeaders };
}

// The request's headers plus host, x-amz-date, x-amz-security-token (with a session token) and Authorization.
export function sign(req: Unsigned, creds: Credentials, region: string, service: string, now = new Date()): Record<string, string> {
  const stamp = amzDate(now);
  const date = stamp.slice(0, 8);
  const headers: Record<string, string> = { ...req.headers, host: new URL(req.url).host, "x-amz-date": stamp };
  if (creds.sessionToken) headers["x-amz-security-token"] = creds.sessionToken;
  const { text, signedHeaders } = canonicalRequest({ ...req, headers });
  const scope = `${date}/${region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(text)].join("\n");
  const signature = createHmac("sha256", signingKey(creds.secretAccessKey, date, region, service)).update(toSign, "utf8").digest("hex");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return headers;
}
