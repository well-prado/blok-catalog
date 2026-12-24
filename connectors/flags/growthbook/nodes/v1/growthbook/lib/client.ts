// The one place the growthbook node talks to GrowthBook: GET {apiHost}/api/features/{clientKey}, the SDK endpoint
// (a client key is public; no other credential). The features are kept for 60 s per connection, decrypted with
// decryptionKey when the SDK connection encrypts them (AES-CBC, "iv.ciphertext" in base64). Errors are the contract's
// common codes; a decryption key never appears in a message.
import { createDecipheriv, createHash } from "node:crypto";

export type Conn = { clientKey?: string; apiHost?: string; decryptionKey?: string };
export type Ctx = { connections?: { growthbook?: Conn } };

const TIMEOUT_MS = 10_000;
export const CACHE_MS = 60_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

const cache = new Map<string, { features: Record<string, unknown>; at: number }>();

export function forgetFeatures() {
  cache.clear();
}

export function decrypt(payload: string, keyB64: string): Record<string, unknown> {
  const [iv, cipher] = payload.split(".");
  const key = Buffer.from(keyB64, "base64");
  const algo = key.length === 16 ? "aes-128-cbc" : key.length === 24 ? "aes-192-cbc" : key.length === 32 ? "aes-256-cbc" : null;
  if (!iv || !cipher || !algo) throw fail("unauthorized", "the growthbook connection's decryptionKey does not decrypt the features");
  try {
    const d = createDecipheriv(algo, key, Buffer.from(iv, "base64"));
    const text = Buffer.concat([d.update(Buffer.from(cipher, "base64")), d.final()]).toString("utf8");
    const features = JSON.parse(text);
    if (!features || typeof features !== "object") throw new Error("not an object");
    return features;
  } catch {
    throw fail("unauthorized", "the growthbook connection's decryptionKey does not decrypt the features");
  }
}

function codeFor(status: number) {
  if (status === 400 || status === 401 || status === 403 || status === 404) return "unauthorized";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "upstream_unavailable";
}

export async function features(ctx: Ctx): Promise<Record<string, unknown>> {
  const conn = ctx.connections?.growthbook;
  if (!conn?.clientKey) throw fail("unauthorized", "the growthbook connection has no clientKey field");
  if (!/^[A-Za-z0-9_-]+$/.test(conn.clientKey)) throw fail("unauthorized", "the growthbook connection's clientKey is not an SDK client key (sdk-...)");
  const host = (conn.apiHost ?? "https://cdn.growthbook.io").replace(/\/+$/, "");
  const key = `${host}|${conn.clientKey}|${conn.decryptionKey ? createHash("sha256").update(conn.decryptionKey).digest("hex").slice(0, 16) : ""}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.features;

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${host}/api/features/${conn.clientKey}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `GrowthBook did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `GrowthBook did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const said = typeof body?.message === "string" ? body.message : typeof body?.error === "string" ? body.error : `HTTP ${res.status}`;
    throw fail(codeFor(res.status), res.status < 500 && res.status !== 429 ? `GrowthBook does not know this clientKey: ${said}` : said);
  }
  let found: Record<string, unknown>;
  if (typeof body?.encryptedFeatures === "string") {
    if (!conn.decryptionKey) throw fail("unauthorized", "the features are encrypted: set decryptionKey on the growthbook connection");
    found = decrypt(body.encryptedFeatures, conn.decryptionKey);
  } else if (body?.features && typeof body.features === "object") found = body.features;
  else throw fail("upstream_unavailable", "GrowthBook answered no features");
  cache.set(key, { features: found, at: Date.now() });
  return found;
}
