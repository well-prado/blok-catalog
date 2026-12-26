// apns/send@1 (implements push/send@1): sends a notification to each device token through the APNs HTTP/2
// provider API, one request per token over one HTTP/2 connection. Credentials come only from the step's `apns`
// connection. The provider token (ES256 JWT from the .p8 key) is cached per key for 50 minutes: Apple refuses a new one
// more often than every 20 minutes and an old one after 60. APNs takes no idempotency key, so a step that has started
// before (ctx.stepStarts > 1) sends nothing and answers maybe_sent; each notification's apns-id and apns-collapse-id
// come from ctx.stepKey, so a duplicate that does reach a device replaces the first instead of stacking.
import { connect, constants, type ClientHttp2Session } from "node:http2";
import { createHash, createPrivateKey, randomUUID, sign, type KeyObject } from "node:crypto";

type Input = {
  tokens: string[];
  title?: string;
  body?: string;
  data?: Record<string, string>;
  badge?: number;
  aps?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  pushType?: string;
  topic?: string;
  priority?: number;
  expiration?: number;
  collapseId?: string;
};
type Conn = { teamId?: string; keyId?: string; privateKey?: string; bundleId?: string; environment?: string; apiBase?: string };
type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { apns?: Conn } };
type Failure = { token: string; reason: string; detail: string };
type Output = { status: "sent" | "maybe_sent"; sent: number; failed: Failure[] };
type Code = "invalid_input" | "unauthorized" | "forbidden" | "rate_limited" | "upstream_unavailable" | "timeout";
// One token's outcome: sent, a reason that is the token's own, or an error that is not about the token.
type Result = { ok: true } | { ok: false; reason: string; code?: Code; detail: string; status?: number };

const TIMEOUT_MS = 10_000;
const PROVIDER_TOKEN_TTL_MS = 50 * 60_000;
const CONCURRENCY = 20;
const MAX_PAYLOAD_BYTES = 4096;
const BASES: Record<string, string> = { production: "https://api.push.apple.com", sandbox: "https://api.sandbox.push.apple.com" };

const fail = (code: Code, message: string, details?: object) => Object.assign(new Error(message), { code, ...(details ? { details } : {}) });
const sha256 = (s: string) => createHash("sha256").update(s).digest();

// Shared by every request of this worker (safe: keyed by the credentials, holds only a signed token and when it was made).
const providerTokens = new Map<string, { jwt: string; at: number }>();

function readKey(text: string): KeyObject {
  try {
    const der = Buffer.from(text.replace(/-----[^-]+-----|\s/g, ""), "base64");
    const key = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
    if (key.asymmetricKeyDetails?.namedCurve === "prime256v1") return key;
  } catch {}
  throw fail("unauthorized", "the apns connection's privateKey is not a P-256 .p8 key");
}

function providerToken(conn: Required<Pick<Conn, "teamId" | "keyId" | "privateKey">>): { jwt: string; cacheKey: string } {
  const cacheKey = sha256(`${conn.teamId}\0${conn.keyId}\0${conn.privateKey}`).toString("hex");
  const now = Date.now();
  const cached = providerTokens.get(cacheKey);
  if (cached && now >= cached.at && now - cached.at < PROVIDER_TOKEN_TTL_MS) return { jwt: cached.jwt, cacheKey };
  const key = readKey(conn.privateKey);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const signing = `${part({ alg: "ES256", kid: conn.keyId })}.${part({ iss: conn.teamId, iat: Math.floor(now / 1000) })}`;
  const signature = sign("sha256", Buffer.from(signing), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  const jwt = `${signing}.${signature}`;
  providerTokens.set(cacheKey, { jwt, at: now });
  return { jwt, cacheKey };
}

// A UUID (version 8: custom) that is the same for the same seed: the same step and token get the same apns-id.
function uuidFrom(seed: string): string {
  const b = sha256(seed).subarray(0, 16);
  b[6] = (b[6]! & 0x0f) | 0x80;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function post(session: ClientHttp2Session, headers: Record<string, string>, payload: string) {
  return new Promise<{ status: number; text: string } | { code: Code; detail: string }>((resolve) => {
    let status = 0;
    let text = "";
    const timer = setTimeout(() => {
      resolve({ code: "timeout", detail: `no answer in ${TIMEOUT_MS / 1000} s` });
      req.close(constants.NGHTTP2_CANCEL);
    }, TIMEOUT_MS);
    const done = (r: { status: number; text: string } | { code: Code; detail: string }) => {
      clearTimeout(timer);
      resolve(r);
    };
    const req = session.request({ ":method": "POST", ...headers });
    req.setEncoding("utf8");
    req.on("response", (h) => (status = Number(h[":status"])));
    req.on("data", (c: string) => (text += c));
    req.on("end", () => done(status ? { status, text } : { code: "upstream_unavailable", detail: "the stream closed without an answer" }));
    req.on("close", () => done(status ? { status, text } : { code: "upstream_unavailable", detail: "the stream closed without an answer" }));
    req.on("error", (e: any) => done({ code: "upstream_unavailable", detail: String(e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name) }));
    req.end(payload);
  });
}

// Apple's documented answers: https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns
function judge(status: number, text: string): Result {
  if (status === 200) return { ok: true };
  let reason = `HTTP ${status}`;
  try {
    reason = JSON.parse(text).reason ?? reason;
  } catch {}
  const not = (code: Code) => ({ ok: false as const, reason: code, code, detail: reason, status });
  if (status === 410) return { ok: false, reason: "expired", detail: reason };
  if (status === 400 && (reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic"))
    return { ok: false, reason: "invalid_token", detail: reason };
  if (status === 403 && /ProviderToken$/.test(reason)) return not("unauthorized");
  if (status === 403) return not("forbidden");
  if (status === 429) return not("rate_limited");
  if (status >= 500) return not("upstream_unavailable");
  return not("invalid_input");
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

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// The aps dictionary: title, body and badge, under what the step's own aps says; a key it gives as null is
// left out (sound: null is silent). With no words to show there is no sound either: Apple takes a background push
// only without both.
function apsOf(input: Input): Record<string, unknown> {
  const own = input.aps ?? {};
  const words = Object.fromEntries(Object.entries({ title: input.title, body: input.body }).filter(([, v]) => v !== undefined));
  const alert = own.alert === undefined || isMap(own.alert) ? { ...words, ...(own.alert as object) } : own.alert;
  const shown = !isMap(alert) || Object.keys(alert).length > 0;
  const aps = {
    ...(shown ? { sound: "default" } : {}),
    ...(input.badge === undefined ? {} : { badge: input.badge }),
    ...own,
    ...(shown ? { alert } : {}),
  };
  return Object.fromEntries(Object.entries(aps).filter(([, v]) => v !== null));
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.apns;
  if (!conn?.teamId || !conn.keyId || !conn.privateKey || !conn.bundleId)
    throw fail("unauthorized", "the apns connection needs its teamId, keyId, privateKey and bundleId fields");
  const env = conn.environment ?? "production";
  if (!BASES[env]) throw fail("invalid_input", 'the apns connection\'s environment must be "production" or "sandbox"');
  if (!Array.isArray(input.tokens) || !input.tokens.length) throw fail("invalid_input", "tokens is empty; nothing was sent");
  for (const field of ["data", "payload"] as const)
    if (input[field] && "aps" in input[field]!) throw fail("invalid_input", `${field} may not hold the key "aps"; nothing was sent`);
  const aps = apsOf(input);
  const shows = ["alert", "badge", "sound"].some((k) => aps[k] !== undefined);
  const pushType = input.pushType ?? (!shows && aps["content-available"] === 1 ? "background" : "alert");
  if (pushType === "alert" && !shows)
    throw fail("invalid_input", "there is nothing to show: give a title, a body or a badge, or aps.content-available 1 for a background push; nothing was sent");
  const payload = JSON.stringify({ ...input.data, ...input.payload, aps });
  if (Buffer.byteLength(payload) > MAX_PAYLOAD_BYTES)
    throw fail("invalid_input", `the payload is ${Buffer.byteLength(payload)} bytes; APNs takes at most ${MAX_PAYLOAD_BYTES}`);
  const { jwt, cacheKey } = providerToken({ teamId: conn.teamId, keyId: conn.keyId, privateKey: conn.privateKey });
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", sent: 0, failed: [] };

  const base = (conn.apiBase ?? BASES[env]!).replace(/\/+$/, "");
  const collapseId = input.collapseId ?? (ctx.stepKey ? sha256(ctx.stepKey).toString("hex").slice(0, 32) : undefined);
  const headers = {
    authorization: `bearer ${jwt}`,
    "apns-topic": input.topic ?? conn.bundleId,
    "apns-push-type": pushType,
    // Apple refuses 10 for a background push.
    "apns-priority": String(input.priority ?? (pushType === "background" ? 5 : 10)),
    ...(input.expiration === undefined ? {} : { "apns-expiration": String(input.expiration) }),
    "content-type": "application/json",
    ...(collapseId ? { "apns-collapse-id": collapseId } : {}),
  };
  let session: ClientHttp2Session | null = null;
  let broken: string | null = null;
  try {
    session = connect(base);
    session.on("error", (e: any) => (broken = String(e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name)));
  } catch (e: any) {
    broken = String(e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name);
  }
  const results = await pool(input.tokens, CONCURRENCY, async (token): Promise<Result> => {
    if (!/^[0-9a-fA-F]+$/.test(token)) return { ok: false, reason: "invalid_token", detail: "not a hex device token" };
    if (!session || broken) return { ok: false, reason: "upstream_unavailable", code: "upstream_unavailable", detail: broken ?? "no connection" };
    const apnsId = ctx.stepKey ? uuidFrom(`${ctx.stepKey}\0${token}`) : randomUUID();
    const r = await post(session, { ...headers, ":path": `/3/device/${token}`, "apns-id": apnsId }, payload);
    if ("code" in r) return { ok: false, reason: r.code, code: r.code, detail: broken ?? r.detail };
    return judge(r.status, r.text);
  });
  session?.close();

  const failures = results.flatMap((r, i) => (r.ok ? [] : [{ token: input.tokens[i]!, ...r }]));
  if (failures.some((f) => f.code === "unauthorized")) providerTokens.delete(cacheKey);
  const sent = results.length - failures.length;
  // A call that may have sent wins: rate_limited says nothing went out (contract nothingDone), so every token must say so.
  const first = failures.find((f) => f.code === "upstream_unavailable" || f.code === "timeout") ?? failures[0];
  if (!sent && first?.code && failures.every((f) => f.code)) {
    const maybe = first.code === "upstream_unavailable" || first.code === "timeout" ? "; a notification may have been sent" : "";
    // Apple's own words, when it answered: ${error.details.reason} of the step.
    const said = first.status ? { status: first.status, reason: first.detail } : undefined;
    throw fail(first.code, `APNs did not take the notification (${first.detail})${maybe}`, said);
  }
  return { status: "sent", sent, failed: failures.map(({ token, reason, detail }) => ({ token, reason, detail })) };
}
