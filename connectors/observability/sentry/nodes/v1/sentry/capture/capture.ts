// sentry/capture@1: reports an error to Sentry as one event through the envelope endpoint
// (POST {apiBase or the DSN's host}/api/<project>/envelope/, X-Sentry-Auth with the DSN's public key). The run's
// context (runId in tags, stepKey and attempt in extra) goes with it. The event_id is ctx.stepKey hashed, so a retried
// step sends the same id and Sentry keeps one event. The DSN comes only from the step's sentry connection.
import { createHash, randomUUID } from "node:crypto";

type Level = "fatal" | "error" | "warning" | "info" | "debug";
type Input = {
  error: { type?: string; message: string; stack?: string };
  level?: Level;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
  user?: Record<string, unknown>;
  environment?: string;
  release?: string;
  fingerprint?: string[];
};
type Ctx = {
  runId?: string | null;
  stepKey?: string | null;
  attempt?: number | null;
  connections?: { sentry?: { dsn?: string; apiBase?: string } };
};
type Output = { accepted: true; id: string };
type Frame = { function?: string; filename: string; lineno?: number; colno?: number };

const TIMEOUT_MS = 10_000;
const CLIENT = "blok-catalog-sentry/0.1.0";

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// https://<publicKey>@<host>[/<path>]/<projectId> → where its envelopes go and the key that signs them.
export function parseDsn(dsn: string, apiBase?: string) {
  let u: URL;
  try {
    u = new URL(dsn);
  } catch {
    throw fail("unauthorized", "the sentry connection's dsn is not a Sentry DSN");
  }
  const parts = u.pathname.split("/").filter(Boolean);
  const project = parts.pop();
  if (!u.username || !project || !/^\d+$/.test(project)) throw fail("unauthorized", "the sentry connection's dsn is not a Sentry DSN");
  const base = (apiBase ?? `${u.protocol}//${u.host}`).replace(/\/+$/, "");
  const prefix = parts.length ? `/${parts.join("/")}` : "";
  return { key: decodeURIComponent(u.username), url: `${base}${prefix}/api/${project}/envelope/` };
}

const eventIdOf = (stepKey?: string | null) =>
  stepKey ? createHash("sha256").update(`blok-step:${stepKey}`).digest("hex").slice(0, 32) : randomUUID().replace(/-/g, "");

// V8 stack lines ("at fn (file:1:2)", "at file:1:2") as Sentry frames, oldest first. Other formats give none.
function framesOf(stack: string): Frame[] {
  const frames: Frame[] = [];
  for (const line of stack.split("\n")) {
    const m = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line);
    if (m) frames.push({ ...(m[1] ? { function: m[1] } : {}), filename: m[2]!, lineno: Number(m[3]), colno: Number(m[4]) });
  }
  return frames.reverse();
}

function eventOf(input: Input, ctx: Ctx, eventId: string) {
  const frames = input.error.stack ? framesOf(input.error.stack) : [];
  const extra: Record<string, unknown> = { ...input.extra };
  if (ctx.stepKey) extra["blok.step_key"] = ctx.stepKey;
  if (ctx.attempt) extra["blok.attempt"] = ctx.attempt;
  if (input.error.stack && !frames.length) extra.stack = input.error.stack;
  const tags: Record<string, string> = { ...input.tags };
  if (ctx.runId) tags["blok.run_id"] = ctx.runId;
  return {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "other",
    logger: "blok",
    level: input.level ?? "error",
    exception: {
      values: [{ type: input.error.type || "Error", value: input.error.message, ...(frames.length ? { stacktrace: { frames } } : {}) }],
    },
    tags,
    extra,
    ...(input.user ? { user: input.user } : {}),
    ...(input.environment ? { environment: input.environment } : {}),
    ...(input.release ? { release: input.release } : {}),
    ...(input.fingerprint?.length ? { fingerprint: input.fingerprint } : {}),
  };
}

async function send(url: string, key: string, envelope: string) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/x-sentry-envelope",
        "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${key}, sentry_client=${CLIENT}`,
      },
      body: envelope,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    let body: any = null;
    try {
      body = JSON.parse(text);
    } catch {}
    return { status: res.status, headers: res.headers, body };
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", "Sentry did not answer in time; the event may have been stored");
    throw fail("upstream_unavailable", `Sentry could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
}

function refusal(status: number, headers: Headers, body: any) {
  const said = typeof body?.detail === "string" ? `Sentry: ${body.detail}` : `Sentry answered HTTP ${status}`;
  if (status === 429) {
    // X-Sentry-Rate-Limits: "<seconds>:<categories>:<scope>:<reason>, ..."; usage_exceeded is the plan's quota.
    const limits = headers.get("x-sentry-rate-limits") ?? "";
    if (limits.split(",").some((l) => l.trim().split(":")[3] === "usage_exceeded")) return fail("quota_exceeded", `${said} (quota spent)`);
    return fail("rate_limited", `${said} (retry after ${headers.get("retry-after") ?? "?"} s)`);
  }
  if (status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 400 || status === 413 || status === 422) return fail("invalid_input", said);
  return fail("upstream_unavailable", said);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.sentry;
  if (!conn?.dsn) throw fail("unauthorized", "the sentry connection has no dsn");
  if (!input.error?.message) throw fail("invalid_input", "error.message is empty");
  const { key, url } = parseDsn(conn.dsn, conn.apiBase);

  const id = eventIdOf(ctx.stepKey);
  const payload = JSON.stringify(eventOf(input, ctx, id));
  const envelope = [
    JSON.stringify({ event_id: id, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: "event", content_type: "application/json", length: Buffer.byteLength(payload) }),
    payload,
  ].join("\n");
  const { status, headers, body } = await send(url, key, envelope);
  if (status >= 200 && status < 300) return { accepted: true, id: typeof body?.id === "string" ? body.id : id };
  throw refusal(status, headers, body);
}
