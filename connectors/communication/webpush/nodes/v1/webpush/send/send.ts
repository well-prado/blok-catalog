// webpush/send@1 (implements push/send@1): sends a notification to browser push subscriptions with the Web Push
// protocol: the payload encrypted with aes128gcm for each subscription (RFC 8291, RFC 8188) and the request signed
// with VAPID (RFC 8292, an ES256 JWT), with node:crypto only. A token is a PushSubscription's JSON
// ({endpoint, keys: {p256dh, auth}}). The VAPID keys come only from the step's `webpush` connection.
// The endpoint is written by the browser, so it is user input: only https endpoints on a host name are reached
// (never an IP address or localhost) and redirects are not followed, unless the connection sets insecureEndpoints.
// No push service takes an idempotency key, so a step that has started before (ctx.stepStarts > 1) sends nothing
// and answers maybe_sent; each message carries a Topic from ctx.stepKey, so a duplicate still waiting in the push
// service replaces the first. With the input `topic`, every later message on that topic does.
import { createCipheriv, createECDH, createHash, createHmac, createPrivateKey, randomBytes, sign, type KeyObject } from "node:crypto";

type Input = { tokens: string[]; title: string; body: string; data?: Record<string, string>; badge?: number; ttlSeconds?: number; urgency?: "very-low" | "low" | "normal" | "high"; topic?: string };
type Conn = { vapidPublicKey?: string; vapidPrivateKey?: string; subject?: string; insecureEndpoints?: string | boolean };
type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { webpush?: Conn } };
type Failure = { token: string; reason: string };
type Output = { status: "sent" | "maybe_sent"; sent: number; failed: Failure[] };
type Code = "invalid_input" | "unauthorized" | "forbidden" | "rate_limited" | "upstream_unavailable" | "timeout";
type Result = { ok: true } | { ok: false; reason: string; code?: Code; detail: string };
type Subscription = { endpoint: URL; p256dh: Buffer; auth: Buffer };

const TIMEOUT_MS = 10_000;
const CONCURRENCY = 20;
const TTL_SECONDS = 28 * 24 * 3600; // keep it four weeks for a browser that is offline
const RECORD_SIZE = 4096;
// One record: 86 bytes of header (salt, rs, idlen, key), the padding delimiter and the 16-byte tag.
const MAX_PAYLOAD_BYTES = RECORD_SIZE - 86 - 1 - 16;

const fail = (code: Code, message: string) => Object.assign(new Error(message), { code });
const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
const b64 = (s: unknown) => (typeof s === "string" && /^[A-Za-z0-9_\-+/]+=*$/.test(s) ? Buffer.from(s, "base64url") : Buffer.alloc(0));

function vapidKey(conn: Conn): KeyObject {
  const pub = b64(conn.vapidPublicKey);
  const d = b64(conn.vapidPrivateKey);
  if (pub.length !== 65 || pub[0] !== 4 || d.length !== 32) throw fail("unauthorized", "the webpush connection's VAPID keys are not a P-256 key pair (base64url)");
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(d);
    if (!ecdh.getPublicKey().equals(pub)) throw new Error("mismatch");
    const jwk = { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url"), d: d.toString("base64url") };
    return createPrivateKey({ key: jwk, format: "jwk" });
  } catch {
    throw fail("unauthorized", "the webpush connection's vapidPrivateKey does not match its vapidPublicKey");
  }
}

function vapidHeader(key: KeyObject, publicKey: string, subject: string, audience: string): string {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const signing = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: audience, exp, sub: subject })}`;
  const signature = sign("sha256", Buffer.from(signing), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${signing}.${signature}, k=${publicKey}`;
}

const isIpOrLocal = (host: string) =>
  /^\[.*\]$/.test(host) || /^\d+(\.\d+){3}$/.test(host) || host === "localhost" || host.endsWith(".localhost") || !host.includes(".");

function parseSubscription(token: string, insecure: boolean): Subscription | string {
  let s: any;
  try {
    s = JSON.parse(token);
  } catch {
    return "not a PushSubscription JSON";
  }
  let endpoint: URL;
  try {
    endpoint = new URL(s?.endpoint);
  } catch {
    return "no endpoint URL";
  }
  if (!insecure && (endpoint.protocol !== "https:" || isIpOrLocal(endpoint.hostname))) return "the endpoint is not https on a public host name";
  if (insecure && !/^https?:$/.test(endpoint.protocol)) return "the endpoint is not http(s)";
  const p256dh = b64(s?.keys?.p256dh);
  const auth = b64(s?.keys?.auth);
  if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) return "keys.p256dh or keys.auth is not a P-256 key and a 16-byte secret";
  return { endpoint, p256dh, auth };
}

// RFC 8291 section 3.4 and RFC 8188: one record, a fresh key pair and salt per message.
function encrypt(plain: Buffer, uaPublic: Buffer, authSecret: Buffer): Buffer {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const ikm = hmac(hmac(authSecret, shared), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]));
  const salt = randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "latin1")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "latin1")).subarray(0, 12);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const sealed = Buffer.concat([cipher.update(Buffer.concat([plain, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, sealed]);
}

function judge(status: number, text: string): Result {
  if (status >= 200 && status < 300) return { ok: true };
  const detail = `HTTP ${status}${text ? `: ${text.slice(0, 200)}` : ""}`;
  if (status === 404 || status === 410) return { ok: false, reason: "expired", detail };
  const code: Code =
    status === 401 ? "unauthorized" : status === 403 ? "forbidden" : status === 429 ? "rate_limited" : status >= 500 ? "upstream_unavailable" : "invalid_input";
  return { ok: false, reason: code, code, detail };
}

async function pool<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.webpush;
  if (!conn?.vapidPublicKey || !conn.vapidPrivateKey || !conn.subject)
    throw fail("unauthorized", "the webpush connection needs its vapidPublicKey, vapidPrivateKey and subject fields");
  if (!/^(mailto:|https:)/.test(conn.subject)) throw fail("unauthorized", "the webpush connection's subject must be a mailto: or https: URL");
  const key = vapidKey(conn);
  if (!Array.isArray(input.tokens) || !input.tokens.length) throw fail("invalid_input", "tokens is empty; nothing was sent");
  const plain = Buffer.from(JSON.stringify({ title: input.title, body: input.body, data: input.data, badge: input.badge }));
  if (plain.length > MAX_PAYLOAD_BYTES)
    throw fail("invalid_input", `the payload is ${plain.length} bytes; Web Push takes at most ${MAX_PAYLOAD_BYTES}`);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", sent: 0, failed: [] };

  const insecure = conn.insecureEndpoints === true || conn.insecureEndpoints === "true";
  const about = input.topic ?? ctx.stepKey;
  const topic = about ? createHash("sha256").update(about).digest("base64url").slice(0, 32) : null;
  const vapid = new Map<string, string>(); // one JWT per push service origin
  const results = await pool(input.tokens, CONCURRENCY, async (token): Promise<Result> => {
    const sub = parseSubscription(token, insecure);
    if (typeof sub === "string") return { ok: false, reason: "invalid_token", detail: sub };
    let body: Buffer;
    try {
      body = encrypt(plain, sub.p256dh, sub.auth);
    } catch {
      return { ok: false, reason: "invalid_token", detail: "keys.p256dh is not a point on P-256" };
    }
    const origin = sub.endpoint.origin;
    if (!vapid.has(origin)) vapid.set(origin, vapidHeader(key, conn.vapidPublicKey!, conn.subject!, origin));
    const headers: Record<string, string> = {
      authorization: vapid.get(origin)!,
      ttl: String(input.ttlSeconds ?? TTL_SECONDS),
      urgency: input.urgency ?? "normal",
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
    };
    if (topic) headers.topic = topic;
    try {
      const res = await fetch(sub.endpoint, { method: "POST", headers, body: new Uint8Array(body), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      return judge(res.status, await res.text().catch(() => ""));
    } catch (e: any) {
      const code: Code = e?.name === "TimeoutError" ? "timeout" : "upstream_unavailable";
      return { ok: false, reason: code, code, detail: code === "timeout" ? `no answer in ${TIMEOUT_MS / 1000} s` : String(e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name) };
    }
  });

  const failures = results.flatMap((r, i) => (r.ok ? [] : [{ token: input.tokens[i]!, ...r }]));
  const sent = results.length - failures.length;
  // A call that may have sent wins: rate_limited says nothing went out (contract nothingDone), so every token must say so.
  const first = failures.find((f) => f.code === "upstream_unavailable" || f.code === "timeout") ?? failures[0];
  if (!sent && first?.code && failures.every((f) => f.code)) {
    const maybe = first.code === "upstream_unavailable" || first.code === "timeout" ? "; a notification may have been sent" : "";
    throw fail(first.code, `the push service did not take the notification (${first.detail})${maybe}`);
  }
  return { status: "sent", sent, failed: failures.map(({ token, reason }) => ({ token, reason })) };
}
