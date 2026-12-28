// expo/send@1 (implements push/send@1): sends a push notification to Expo push tokens through the Expo push API,
// 100 messages per request. The optional access token comes only from the step's `expo` connection. Expo takes no
// idempotency key, so a step that has started before (ctx.stepStarts > 1) sends nothing and answers maybe_sent.

import { createHash } from "node:crypto";

type Input = {
  tokens: string[]; title: string; body: string; data?: Record<string, string>; badge?: number;
  ttlSeconds?: number; urgency?: "normal" | "high"; topic?: string; channelId?: string;
};
type Ctx = { stepStarts?: number | null; connections?: { expo?: { accessToken?: string; apiBase?: string } } };
type Failure = { token: string; reason: string };
type Ticket = { token: string; id: string };
type Output = { status: "sent" | "maybe_sent"; sent: number; failed: Failure[]; tickets?: Ticket[] };
type Code = "invalid_input" | "unauthorized" | "forbidden" | "rate_limited" | "upstream_unavailable" | "timeout";
type Result = { token: string; id?: string; reason?: string; code?: Code; detail?: string };

const TIMEOUT_MS = 10_000;
const BATCH = 100;
const TOKEN = /^Expo(?:nent)?PushToken\[[^\]]+\]$/;

const fail = (code: Code, message: string) => Object.assign(new Error(message), { code });

function codeFor(status: number): Code {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

// Apple refuses a collapse id over 64 bytes.
const topicId = (topic?: string) => (topic && Buffer.byteLength(topic) > 64 ? createHash("sha256").update(topic).digest("hex") : topic);

// One request of up to 100 messages; every token in it gets a result.
async function sendBatch(url: string, headers: Record<string, string>, tokens: string[], input: Input): Promise<Result[]> {
  const topic = topicId(input.topic);
  const messages = tokens.map((to) => ({
    to, title: input.title, body: input.body, data: input.data, badge: input.badge, sound: "default",
    // collapseId replaces one in transit, and one on an iPhone's screen; tag, one on an Android's.
    ttl: input.ttlSeconds, priority: input.urgency, collapseId: topic, tag: topic, channelId: input.channelId,
  }));
  const all = (code: Code, detail: string) => tokens.map((token) => ({ token, reason: code, code, detail }));
  let res: Response;
  let body: any = null;
  try {
    res = await fetch(url, { method: "POST", headers, body: JSON.stringify(messages), signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {}
  } catch (e: any) {
    if (e?.name === "TimeoutError") return all("timeout", `no answer in ${TIMEOUT_MS / 1000} s`);
    return all("upstream_unavailable", String(e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name));
  }
  const said = Array.isArray(body?.errors) ? body.errors.map((x: any) => `${x?.code}: ${x?.message}`).join("; ") : `HTTP ${res.status}`;
  if (res.status !== 200) return all(codeFor(res.status), said);
  if (!Array.isArray(body?.data)) return all(Array.isArray(body?.errors) ? "invalid_input" : "upstream_unavailable", said);
  return tokens.map((token, i): Result => {
    const t = body.data[i];
    if (t?.status === "ok" && typeof t.id === "string") return { token, id: t.id };
    if (t?.status === "error") {
      const kind = t.details?.error;
      return { token, reason: kind === "DeviceNotRegistered" ? "expired" : String(kind ?? t.message ?? "error") };
    }
    return { token, reason: "upstream_unavailable", code: "upstream_unavailable", detail: "Expo answered no ticket for it" };
  });
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.expo ?? {};
  if (!Array.isArray(input.tokens) || !input.tokens.length) throw fail("invalid_input", "tokens is empty; nothing was sent");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", sent: 0, failed: [] };

  const url = `${(conn.apiBase ?? "https://exp.host").replace(/\/+$/, "")}/--/api/v2/push/send`;
  const headers: Record<string, string> = { accept: "application/json", "content-type": "application/json" };
  if (conn.accessToken) headers.authorization = `Bearer ${conn.accessToken}`;
  // Results keep the order of input.tokens; a token that is not an Expo push token is never sent.
  const results: Result[] = input.tokens.map((token) => ({ token, reason: "invalid_token" }));
  const valid = input.tokens.flatMap((t, i) => (TOKEN.test(t) ? [i] : []));
  for (let b = 0; b < valid.length; b += BATCH) {
    const at = valid.slice(b, b + BATCH);
    const answers = await sendBatch(url, headers, at.map((i) => input.tokens[i]!), input);
    at.forEach((i, k) => (results[i] = answers[k]!));
  }

  const tickets = results.flatMap((r) => (r.id ? [{ token: r.token, id: r.id }] : []));
  const failures = results.filter((r) => !r.id);
  // A call that may have sent wins: rate_limited says nothing went out (contract nothingDone), so every token must say so.
  const first = failures.find((f) => f.code === "upstream_unavailable" || f.code === "timeout") ?? failures[0];
  if (!tickets.length && first?.code && failures.every((f) => f.code)) {
    const maybe = first.code === "upstream_unavailable" || first.code === "timeout" ? "; a notification may have been sent" : "";
    throw fail(first.code, `Expo did not take the notification (${first.detail})${maybe}`);
  }
  const failed = failures.map((f) => ({ token: f.token, reason: f.reason! }));
  return { status: "sent", sent: tickets.length, failed, ...(tickets.length ? { tickets } : {}) };
}
