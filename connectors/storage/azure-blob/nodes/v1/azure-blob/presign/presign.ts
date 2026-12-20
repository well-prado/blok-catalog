// azure-blob/presign@1: a time-limited URL to read (GET) or write (PUT) one blob. With the connection's accountKey it
// signs a service SAS here (HMAC-SHA256, no request goes out); with only a sasToken it hands out the blob URL with
// that token, which expires when the token does. Nothing changes, so it has no effects.
import { blobPath, checkKey, fail, ready, serviceSas, type Ctx } from "../lib/azure";

type Input = { key: string; method?: "GET" | "PUT"; expiresIn?: number; contentType?: string };
type Headers = { "x-ms-blob-type"?: string; "content-type"?: string };
type Output = { url: string; method: "GET" | "PUT"; expiresAt: string; headers?: Headers };

const MAX_EXPIRY = 7 * 24 * 3600;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = checkKey(input.key);
  const method = input.method ?? "GET";
  if (method !== "GET" && method !== "PUT") throw fail("invalid_input", "method must be GET or PUT");
  const expiresIn = input.expiresIn ?? 3600;
  if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > MAX_EXPIRY)
    throw fail("invalid_input", `expiresIn must be 1 to ${MAX_EXPIRY} seconds`);
  const r = ready(ctx);
  const url = r.base + blobPath(r, key);
  const headers: Headers | undefined =
    method === "PUT" ? { "x-ms-blob-type": "BlockBlob", ...(input.contentType ? { "content-type": input.contentType } : {}) } : undefined;
  const out = (u: string, expiresAt: string): Output => (headers ? { url: u, method, expiresAt, headers } : { url: u, method, expiresAt });
  if (!r.key) {
    const se = new URLSearchParams(r.sas).get("se");
    if (!se || Number.isNaN(Date.parse(se))) throw fail("unauthorized", "the connection's sasToken has no readable expiry (se)");
    return out(`${url}?${r.sas}`, new Date(se).toISOString());
  }
  const expiry = new Date(Date.now() + expiresIn * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const permissions = method === "GET" ? "r" : "cw";
  const contentType = method === "GET" ? input.contentType : undefined; // rsct: the Content-Type a GET answers with
  return out(`${url}?${serviceSas({ ...r, key: r.key }, key, { permissions, expiry, contentType })}`, new Date(expiry).toISOString());
}
