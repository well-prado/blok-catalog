// firebase/fcm-send@1 (implements push/send@1): sends a push notification through Firebase Cloud Messaging (HTTP v1
// messages:send) to one device token, a topic, or a list of tokens (one request each: FCM v1 has no multicast). The
// project and access token come only from the step's `firebase` connection. FCM takes no idempotency key, so a step
// that has started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.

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
};
type Ctx = {
  stepStarts?: number | null;
  connections?: { firebase?: { projectId?: string; accessToken?: string; apiBase?: string } };
};
type Failed = { token: string; reason: string };
type Output = { status: "sent" | "maybe_sent"; messageId?: string; sent: number; failed: Failed[] };

const TIMEOUT_MS = 10_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// An HTTP status as the catalog's common code (STANDARD.md).
const codeFor = (status: number) =>
  status === 400 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 403 ? "forbidden"
  : status === 404 ? "not_found"
  : status === 429 ? "rate_limited"
  : status >= 500 ? "upstream_unavailable"
  : "provider_rejected";

type Answer = { ok: true; name: string } | { ok: false; status: number; said: string; fcmCode?: string; retryAfter: string | null };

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
  return { ok: false, status: res.status, said, fcmCode, retryAfter: res.headers.get("retry-after") };
}

function thrown(a: Extract<Answer, { ok: false }>, note = "") {
  const code = codeFor(a.status);
  if (code === "rate_limited") return fail(code, `${a.said} (retry after ${a.retryAfter ?? "?"} s)${note}`);
  if (code === "upstream_unavailable") return fail(code, `${a.said}; the message may have been sent${note}`);
  return fail(code, `${a.said}${note}`);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.firebase;
  if (!conn?.projectId || !conn.accessToken) throw new Error("the firebase connection needs its projectId and accessToken fields");
  const targets = [input.token, input.topic, input.tokens].filter((t) => t !== undefined).length;
  if (targets !== 1) throw fail("invalid_input", "give exactly one of token, topic or tokens; nothing was sent");
  if (input.tokens && !input.tokens.length) throw fail("invalid_input", "tokens is empty; nothing was sent");
  for (const [k, v] of Object.entries(input.data ?? {}))
    if (typeof v !== "string") throw fail("invalid_input", `data.${k} is not a string (FCM takes only strings); nothing was sent`);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", sent: 0, failed: [] };

  const base = (conn.apiBase ?? "https://fcm.googleapis.com").replace(/\/+$/, "");
  const url = `${base}/v1/projects/${encodeURIComponent(conn.projectId)}/messages:send`;
  const top = Object.fromEntries(Object.entries({ title: input.title, body: input.body }).filter(([, v]) => v !== undefined));
  const notification = input.notification || Object.keys(top).length ? { ...top, ...input.notification } : undefined;
  const extra =
    input.badge === undefined
      ? {}
      : { apns: { payload: { aps: { badge: input.badge } } }, android: { notification: { notification_count: input.badge } } };
  const message = (target: object) => ({ ...target, notification, data: input.data, ...extra });

  if (!input.tokens) {
    const a = await send(url, conn.accessToken, message(input.token ? { token: input.token } : { topic: input.topic }));
    if (!a.ok) throw thrown(a); // 404 UNREGISTERED: the app should forget this token
    return { status: "sent", messageId: a.name, sent: 1, failed: [] };
  }
  // Many tokens: a token FCM refuses (UNREGISTERED, INVALID_ARGUMENT) goes in failed; anything else stops the batch.
  // A limit reached after some went out is an answer: the error rate_limited says nothing was sent (contract nothingDone).
  let sent = 0;
  const failed: Failed[] = [];
  for (const [i, token] of input.tokens.entries()) {
    const a = await send(url, conn.accessToken, message({ token }));
    if (a.ok) sent++;
    else if (a.status === 400 || a.status === 404) failed.push({ token, reason: a.fcmCode ?? a.said });
    else if (a.status === 429 && sent) {
      failed.push(...input.tokens.slice(i).map((t) => ({ token: t, reason: "rate_limited" })));
      break;
    } else throw thrown(a, ` (${sent} of ${input.tokens.length} sent before)`);
  }
  return { status: "sent", sent, failed };
}
