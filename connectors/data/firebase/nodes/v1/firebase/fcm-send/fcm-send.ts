// firebase/fcm-send@1 (implements push/send@1): sends a push notification through Firebase Cloud Messaging (HTTP v1
// messages:send) to one device token, a topic, or a list of tokens (one request each: FCM v1 has no multicast). The
// project and credential come only from the step's `firebase` connection. FCM takes no idempotency key, so a step
// that has started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.
import { signIn, type Conn } from "../lib/auth";

type Options = Record<string, unknown>;
type Notification = { title?: string; body?: string; image?: string };
type Input = {
  token?: string;
  topic?: string;
  tokens?: string[];
  notification?: Notification;
  title?: string;
  body?: string;
  data?: Record<string, string>;
  badge?: number;
  android?: Options;
  apns?: Options;
  webpush?: Options;
  fcmOptions?: Options;
};
type Ctx = {
  stepStarts?: number | null;
  connections?: { firebase?: Conn };
};
type Failed = { token: string; reason: string; detail?: string };
type Output = { status: "sent" | "maybe_sent"; messageId?: string; sent: number; failed: Failed[] };

const TIMEOUT_MS = 10_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string, details?: object) =>
  Object.assign(new Error(message), { code, ...waitOf(code, message), ...(details ? { details } : {}) });

// An HTTP status as the catalog's common code (STANDARD.md).
const codeFor = (status: number) =>
  status === 400 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 403 ? "forbidden"
  : status === 404 ? "not_found"
  : status === 429 ? "rate_limited"
  : status >= 500 ? "upstream_unavailable"
  : "provider_rejected";

// What FCM answered, in its own words: `error.status`, `error.message` and the FcmError's errorCode.
type Refusal = { status: number; error?: string; code?: string; message?: string };
type Answer = { ok: true; name: string } | { ok: false; status: number; said: string; fcmCode?: string; refusal: Refusal; retryAfter: string | null };

async function send(url: string, accessToken: string, message: object): Promise<Answer> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ message }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `FCM did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the message may have been sent`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && typeof body?.name === "string") return { ok: true, name: body.name };
  const fcmCode = body?.error?.details?.find((d: any) => d?.errorCode)?.errorCode;
  const said = `${body?.error ? `${body.error.status}: ${body.error.message}` : `HTTP ${res.status}`}${fcmCode ? ` (${fcmCode})` : ""}`;
  const refusal: Refusal = { status: res.status, error: body?.error?.status, code: fcmCode, message: body?.error?.message };
  return { ok: false, status: res.status, said, fcmCode, refusal, retryAfter: res.headers.get("retry-after") };
}

function thrown(a: Extract<Answer, { ok: false }>, note = "") {
  const code = codeFor(a.status);
  if (code === "rate_limited") return fail(code, `${a.said} (retry after ${a.retryAfter ?? "?"} s)${note}`, a.refusal);
  if (code === "upstream_unavailable") return fail(code, `${a.said}; the message may have been sent${note}`, a.refusal);
  return fail(code, `${a.said}${note}`, a.refusal);
}

const isMap = (v: unknown): v is Options => typeof v === "object" && v !== null && !Array.isArray(v);

// `top` laid over `base`, map by map.
function over(base: Options, top: Options = {}): Options {
  const out = { ...base };
  for (const [k, v] of Object.entries(top)) out[k] = isMap(v) && isMap(out[k]) ? over(out[k], v) : v;
  return out;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.firebase;
  const targets = [input.token, input.topic, input.tokens].filter((t) => t !== undefined).length;
  if (targets !== 1) throw fail("invalid_input", "give exactly one of token, topic or tokens; nothing was sent");
  if (input.tokens && !input.tokens.length) throw fail("invalid_input", "tokens is empty; nothing was sent");
  for (const [k, v] of Object.entries(input.data ?? {}))
    if (typeof v !== "string") throw fail("invalid_input", `data.${k} is not a string (FCM takes only strings); nothing was sent`);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", sent: 0, failed: [] };

  const google = await signIn(conn);
  const base = (conn?.apiBase ?? "https://fcm.googleapis.com").replace(/\/+$/, "");
  const url = `${base}/v1/projects/${encodeURIComponent(google.projectId)}/messages:send`;
  const top = Object.fromEntries(Object.entries({ title: input.title, body: input.body }).filter(([, v]) => v !== undefined));
  const notification = input.notification || Object.keys(top).length ? { ...top, ...input.notification } : undefined;
  const badge = input.badge;
  const message = (target: object) => ({
    ...target,
    notification,
    data: input.data,
    // What the step says for a platform wins over the badge both get.
    apns: badge === undefined ? input.apns : over({ payload: { aps: { badge } } }, input.apns),
    android: badge === undefined ? input.android : over({ notification: { notification_count: badge } }, input.android),
    webpush: input.webpush,
    fcm_options: input.fcmOptions,
  });
  const post = async (target: object) => {
    const a = await send(url, google.accessToken, message(target));
    if (!a.ok && a.status === 401) google.refused();
    return a;
  };

  if (!input.tokens) {
    const a = await post(input.token ? { token: input.token } : { topic: input.topic });
    if (!a.ok) throw thrown(a); // 404 UNREGISTERED: the app should forget this token
    return { status: "sent", messageId: a.name, sent: 1, failed: [] };
  }
  // Many tokens: a token FCM refuses (UNREGISTERED, INVALID_ARGUMENT) goes in failed; anything else stops the batch.
  // A limit reached after some went out is an answer: the error rate_limited says nothing was sent (contract nothingDone).
  let sent = 0;
  const failed: Failed[] = [];
  for (const [i, token] of input.tokens.entries()) {
    const a = await post({ token });
    if (a.ok) sent++;
    else if (a.status === 400 || a.status === 404) failed.push({ token, reason: a.fcmCode ?? a.said, detail: a.refusal.message ?? a.said });
    else if (a.status === 429 && sent) {
      failed.push(...input.tokens.slice(i).map((t) => ({ token: t, reason: "rate_limited" })));
      break;
    } else throw thrown(a, ` (${sent} of ${input.tokens.length} sent before)`);
  }
  return { status: "sent", sent, failed };
}
