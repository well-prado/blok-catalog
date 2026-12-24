// AWS Signature Version 4 with node:crypto, no SDK: the headers that sign one request.
// https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html
import { createHash, createHmac } from "node:crypto";

export type Credentials = { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
export type ToSign = {
  method: string;
  url: string;
  headers: Record<string, string>; // the headers to sign besides host and x-amz-date (lower-case names)
  body: string;
  region: string;
  service: string;
  date: Date;
};

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const hmac = (key: string | Buffer, s: string) => createHmac("sha256", key).update(s, "utf8").digest();

// RFC 3986 encoding, as SigV4 wants it ('!*\'() encoded too).
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export const amzDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

function canonicalQuery(params: URLSearchParams) {
  return [...params]
    .map(([k, v]) => [encode(k), encode(v)])
    .sort(([a, b], [c, d]) => (a! < c! ? -1 : a! > c! ? 1 : b! < d! ? -1 : b! > d! ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

// The headers to send: the given ones plus host (only for signing), x-amz-date, x-amz-security-token and authorization.
export function sign(req: ToSign, creds: Credentials): Record<string, string> {
  const url = new URL(req.url);
  const stamp = amzDate(req.date);
  const day = stamp.slice(0, 8);
  const signed: Record<string, string> = { ...req.headers, host: url.host, "x-amz-date": stamp };
  if (creds.sessionToken) signed["x-amz-security-token"] = creds.sessionToken;
  const names = Object.keys(signed).map((n) => n.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(signed).map(([k, v]) => [k.toLowerCase(), v]));
  const canonicalHeaders = names.map((n) => `${n}:${String(lower[n]).trim().replace(/\s+/g, " ")}\n`).join("");
  const path = url.pathname.split("/").map(encode).join("/") || "/"; // encoded twice, as every service but S3 wants it
  const canonical = [req.method, path, canonicalQuery(url.searchParams), canonicalHeaders, names.join(";"), sha256(req.body)].join("\n");
  const scope = `${day}/${req.region}/${req.service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(canonical)].join("\n");
  let key = hmac(`AWS4${creds.secretAccessKey}`, day);
  for (const part of [req.region, req.service, "aws4_request"]) key = hmac(key, part);
  const signature = createHmac("sha256", key).update(toSign, "utf8").digest("hex");
  const { host: _host, ...send } = signed;
  return {
    ...send,
    authorization: `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
  };
}
