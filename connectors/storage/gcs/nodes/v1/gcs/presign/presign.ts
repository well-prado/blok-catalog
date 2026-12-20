// gcs/presign@1: a V4 signed URL to read (GET) or write (PUT) one object of the connection's bucket, signed here with
// the service account's RSA private key (no request goes out, nothing changes, so it has no effects). An accessToken
// alone cannot sign a URL: such a connection answers unauthorized.
import { checkKey, fail, ready, signUrl, type Ctx } from "../lib/gcs";

type Input = { key: string; method?: "GET" | "PUT"; expiresIn?: number; contentType?: string };
type Output = { url: string; method: "GET" | "PUT"; expiresAt: string; headers?: { "content-type": string } };

const MAX_EXPIRY = 7 * 24 * 3600; // V4's limit

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = checkKey(input.key);
  const method = input.method ?? "GET";
  if (method !== "GET" && method !== "PUT") throw fail("invalid_input", "method must be GET or PUT");
  const expiresIn = input.expiresIn ?? 3600;
  if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > MAX_EXPIRY)
    throw fail("invalid_input", `expiresIn must be 1 to ${MAX_EXPIRY} seconds`);
  const r = ready(ctx);
  if (!r.account) throw fail("unauthorized", "presign signs with a service account: the gcs connection needs serviceAccountJson");
  const now = new Date(Math.floor(Date.now() / 1000) * 1000);
  const contentType = method === "PUT" ? input.contentType : undefined; // a signed header the uploader must send
  const url = signUrl({ ...r, account: r.account }, { method, key, expiresIn, contentType, now });
  const expiresAt = new Date(now.getTime() + expiresIn * 1000).toISOString();
  return contentType ? { url, method, expiresAt, headers: { "content-type": contentType } } : { url, method, expiresAt };
}
