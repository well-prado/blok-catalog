// A fake APNs provider API (POST /3/device/<token>) over cleartext HTTP/2, for this connector's tests. APNs speaks
// only HTTP/2, so this fake does not use kit/fake-http.ts (HTTP/1): it is a node:http2 server that records every
// request, checks the ES256 provider token against the public key it is given, and lets a test script answers first.
// Run alone: bun fake/server.ts   (prints its URL and a key to bind as the apns connection)
// Answers follow Apple's documented shape: 200 with an apns-id header, else {"reason": ".."} (410 adds "timestamp").
import http2, { constants, type Http2Session, type ServerHttp2Stream } from "node:http2";
import { generateKeyPairSync, verify, type KeyObject } from "node:crypto";

export const FAKE_TEAM = "TEAM123456";
export const FAKE_KEY_ID = "KEY1234567";
export const FAKE_BUNDLE = "com.example.app";
export const UNREGISTERED_TOKEN = "dead".repeat(16); // a device that uninstalled the app: 410 Unregistered
export const BAD_TOKEN = "badd".repeat(16); // a token APNs does not know (or one from the other environment)

export type ApnsRequest = { method: string; path: string; headers: Record<string, string>; body: any };
export type ApnsScript = { status?: number; reason?: string; drop?: boolean; hang?: boolean; times?: number };

const b64json = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

// The provider token check APNs makes: ES256 by the team's key, kid and iss matching, iat within the last hour.
function tokenProblem(auth: string | undefined, publicKey: KeyObject): string | null {
  const jwt = /^bearer (.+)$/.exec(auth ?? "")?.[1];
  if (!jwt) return "MissingProviderToken";
  const [h, c, s] = jwt.split(".");
  try {
    const header = b64json(h!);
    const claims = b64json(c!);
    const ok = verify("sha256", Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s!, "base64url"));
    if (!ok || header.alg !== "ES256" || header.kid !== FAKE_KEY_ID || claims.iss !== FAKE_TEAM) return "InvalidProviderToken";
    if (Date.now() / 1000 - claims.iat > 3600) return "ExpiredProviderToken";
    return null;
  } catch {
    return "InvalidProviderToken";
  }
}

export async function startFakeApns(publicKey: KeyObject) {
  const requests: ApnsRequest[] = [];
  let scripted: (ApnsScript & { used: number })[] = [];
  const sessions = new Set<Http2Session>();
  const hanging = new Set<ServerHttp2Stream>();
  let nextId = 1;
  const server = http2.createServer();
  server.on("session", (s) => {
    sessions.add(s);
    s.on("close", () => sessions.delete(s));
  });
  server.on("stream", (stream: ServerHttp2Stream, headers) => {
    let text = "";
    stream.on("error", () => {}); // a stream the fake drops on purpose errors on this side too
    stream.setEncoding("utf8");
    stream.on("data", (c) => (text += c));
    stream.on("end", () => {
      const plain: Record<string, string> = {};
      for (const [k, v] of Object.entries(headers)) if (!k.startsWith(":")) plain[k] = String(v);
      let body: any = null;
      try {
        body = JSON.parse(text);
      } catch {}
      requests.push({ method: String(headers[":method"]), path: String(headers[":path"]), headers: plain, body });
      const answer = (status: number, reason?: string) => {
        if (!reason) {
          stream.respond({ ":status": status, "apns-id": plain["apns-id"] ?? `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}` });
          return stream.end();
        }
        stream.respond({ ":status": status, "content-type": "application/json", "apns-id": plain["apns-id"] ?? "" });
        stream.end(JSON.stringify(status === 410 ? { reason, timestamp: Date.now() } : { reason }));
      };
      const s = scripted.find((x) => x.used < (x.times ?? 1));
      if (s) {
        s.used++;
        if (s.hang) return void hanging.add(stream);
        if (s.drop) return stream.close(constants.NGHTTP2_INTERNAL_ERROR);
        return answer(s.status ?? 200, s.reason);
      }
      const token = /^\/3\/device\/([^/]+)$/.exec(String(headers[":path"]))?.[1];
      if (headers[":method"] !== "POST" || !token) return answer(404, "BadPath");
      const problem = tokenProblem(plain.authorization, publicKey);
      if (problem) return answer(403, problem);
      if (!plain["apns-topic"]) return answer(400, "MissingTopic");
      if (plain["apns-topic"] !== FAKE_BUNDLE) return answer(400, "DeviceTokenNotForTopic");
      if (!body?.aps) return answer(400, "PayloadEmpty");
      if (Buffer.byteLength(text) > 4096) return answer(413, "PayloadTooLarge");
      if (token === UNREGISTERED_TOKEN) return answer(410, "Unregistered");
      if (token === BAD_TOKEN) return answer(400, "BadDeviceToken");
      return answer(200);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    script: (...answers: ApnsScript[]) => void scripted.push(...answers.map((a) => ({ ...a, used: 0 }))),
    reset: () => {
      requests.length = 0;
      scripted = [];
      for (const st of hanging) st.close(constants.NGHTTP2_CANCEL);
      hanging.clear();
    },
    stop: () => {
      for (const s of sessions) s.destroy();
      server.close();
    },
  };
}

// A throwaway P-256 key, as an Apple .p8 holds: the test binds its PKCS#8 PEM as the connection's privateKey.
export function fakeKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  return { pem: privateKey.export({ format: "pem", type: "pkcs8" }).toString(), publicKey };
}

if (import.meta.main) {
  const keys = fakeKeyPair();
  const fake = await startFakeApns(keys.publicKey);
  console.log(`fake APNs on ${fake.url}  (teamId ${FAKE_TEAM}, keyId ${FAKE_KEY_ID}, bundleId ${FAKE_BUNDLE})`);
  console.log(`privateKey (PKCS#8, base64): ${keys.pem.replace(/-----[^-]+-----|\s/g, "")}`);
}
