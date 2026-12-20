// A fake Web Push service (RFC 8030 push resource, RFC 8292 VAPID), for this connector's tests. A push message
// body is binary (aes128gcm, RFC 8188), which kit/fake-http.ts would decode as text, so this fake is its own small
// Bun.serve that keeps the raw bytes; a test decrypts them with the subscription's private key.
// Run alone: bun fake/server.ts   (prints a VAPID key pair and a push endpoint)
// Answers as push services do: 201 Created with a Location, 404/410 for a subscription that is gone, 401/403 for a
// VAPID header that does not verify, 400 without TTL or Content-Encoding, 413 for a body over 4096 bytes.
import { createECDH, createPublicKey, verify } from "node:crypto";

export type PushRequest = { method: string; path: string; headers: Headers; body: Buffer };
export type PushScript = { status?: number; drop?: boolean; times?: number };

export const GONE = "/push/gone"; // an unsubscribed browser: 410 Gone
export const MISSING = "/push/missing"; // a subscription the service never had: 404

const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));
const b64json = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

// A VAPID key pair as a server holds it: the uncompressed public point and the private scalar, base64url.
export function vapidKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: ecdh.getPrivateKey().toString("base64url") };
}

function vapidProblem(auth: string | null, publicKey: string, origin: string): [number, string] | null {
  const m = /^vapid t=([^,\s]+),\s*k=([A-Za-z0-9_-]+)$/.exec(auth ?? "");
  if (!m) return [401, "missing or malformed VAPID authorization"];
  if (m[2] !== publicKey) return [403, "the VAPID key is not the one this subscription was made with"];
  const [h, c, s] = m[1]!.split(".");
  try {
    const point = Buffer.from(publicKey, "base64url");
    const key = createPublicKey({
      key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") },
      format: "jwk",
    });
    const ok = verify("sha256", Buffer.from(`${h}.${c}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(s!, "base64url"));
    const header = b64json(h!);
    const claims = b64json(c!);
    const now = Date.now() / 1000;
    if (!ok || header.alg !== "ES256") return [403, "the VAPID signature does not verify"];
    if (claims.aud !== origin) return [403, "aud is not this push service's origin"];
    if (!(claims.exp > now && claims.exp <= now + 24 * 3600)) return [403, "exp is not within the next 24 hours"];
    if (!/^(mailto:|https:)/.test(String(claims.sub))) return [403, "sub is not a mailto: or https: URL"];
    return null;
  } catch {
    return [403, "the VAPID token cannot be read"];
  }
}

export function startFakePush(vapidPublicKey: string) {
  const requests: PushRequest[] = [];
  let scripted: (PushScript & { used: number })[] = [];
  let nextId = 1;
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      requests.push({ method: req.method, path: url.pathname, headers: req.headers, body: Buffer.from(await req.arrayBuffer()) });
      const s = scripted.find((x) => x.used < (x.times ?? 1));
      if (s) {
        s.used++;
        return s.drop ? dropped() : new Response(null, { status: s.status ?? 201 });
      }
      if (req.method !== "POST" || !url.pathname.startsWith("/push/")) return new Response("not found", { status: 404 });
      const problem = vapidProblem(req.headers.get("authorization"), vapidPublicKey, url.origin);
      if (problem) return new Response(problem[1], { status: problem[0] });
      if (!req.headers.get("ttl")) return new Response("TTL is required", { status: 400 });
      if (req.headers.get("content-encoding") !== "aes128gcm") return new Response("aes128gcm is required", { status: 400 });
      if (requests.at(-1)!.body.length > 4096) return new Response("payload too large", { status: 413 });
      if (url.pathname === GONE) return new Response("push subscription has unsubscribed or expired", { status: 410 });
      if (url.pathname === MISSING) return new Response("not found", { status: 404 });
      return new Response(null, { status: 201, headers: { location: `${url.origin}/message/${nextId++}` } });
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}`,
    requests,
    script: (...answers: PushScript[]) => void scripted.push(...answers.map((a) => ({ ...a, used: 0 }))),
    reset: () => {
      requests.length = 0;
      scripted = [];
    },
    stop: () => server.stop(true),
  };
}

if (import.meta.main) {
  const keys = vapidKeys();
  const fake = startFakePush(keys.publicKey);
  console.log(`fake push service on ${fake.url}: endpoints ${fake.url}/push/<anything>`);
  console.log(`vapidPublicKey ${keys.publicKey}\nvapidPrivateKey ${keys.privateKey}\n(bind insecureEndpoints=true: the fake is plain http)`);
}
