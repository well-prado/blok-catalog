// The aws-iam nodes' one call to AWS IAM: the credential from the step's `aws-iam` connection, a timeout, and its
// refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
import { sign } from "./sigv4.ts";

export type Conn = { accessKeyId?: string; secretAccessKey?: string; sessionToken?: string; region?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { "aws-iam"?: Conn } };
export type Send = {
  query?: Record<string, unknown>; // undefined values are left out
  json?: unknown;
  form?: Record<string, unknown>;
  body?: BodyInit;
  headers?: Record<string, string>;
  write?: boolean; // the service takes no idempotency key: a lost answer may hide a write that happened
};
export type Answer = { status: number; headers: Headers; bytes: Uint8Array; data: any };

const TIMEOUT_MS = 30_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connection(ctx: Ctx): Conn {
  const conn = ctx.connections?.["aws-iam"];
  if (!conn?.accessKeyId) throw new Error("the aws-iam connection has no accessKeyId field");
  if (!conn?.secretAccessKey) throw new Error("the aws-iam connection has no secretAccessKey field");
  return conn;
}

// A refused request's HTTP status as the catalog's common code.
const refusedCode = (status: number) =>
  status === 400 || status === 413 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 402 ? "provider_rejected"
  : status === 403 ? "forbidden"
  : status === 404 || status === 410 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : status === 429 ? "rate_limited"
  : status >= 500 || status === 408 ? "upstream_unavailable"
  : "provider_rejected";

const pairs = (o: Record<string, unknown> = {}) =>
  new URLSearchParams(Object.entries(o).flatMap(([k, v]) => (v === undefined || v === null ? [] : [[k, String(v)]])));

const parse = (bytes: Uint8Array): any => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null; // not JSON: a file, an empty answer, or a proxy's HTML page
  }
};

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
const unescape = (x: string) => x.replace(/&(?:(lt|gt|quot|apos|amp)|#(\d+)|#x([\da-f]+));/gi, (_, name, dec, hex) => ENTITIES[name] ?? String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)));
// IAM answers XML with no attributes and no name nested in itself: the first <name>, and every <member> of <list>.
export const tag = (xml: string, name: string) => unescape(new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? "");
export const blocks = (xml: string, list: string) => [...(new RegExp(`<${list}>([^]*?)</${list}>`).exec(xml)?.[1] ?? "").matchAll(/<member>([^]*?)<\/member>/g)].map((m) => m[1]!);

const CODES: Record<string, string> = {
  NoSuchEntity: "not_found", EntityAlreadyExists: "conflict", DeleteConflict: "conflict", EntityTemporarilyUnmodifiable: "conflict", LimitExceeded: "quota_exceeded", ConcurrentModification: "upstream_unavailable",
  Throttling: "rate_limited", ThrottlingException: "rate_limited", InvalidClientTokenId: "unauthorized", SignatureDoesNotMatch: "unauthorized", ExpiredToken: "unauthorized", IncompleteSignature: "unauthorized", RequestExpired: "unauthorized",
};
export async function action(ctx: Ctx, name: string, params: Record<string, unknown>, write = false): Promise<string> {
  const { bytes } = await call(ctx, "POST", "/", { form: { Action: name, ...params, Version: "2010-05-08" }, write });
  return new TextDecoder().decode(bytes);
}
export const userOf = (x: string) => ({
  userName: tag(x, "UserName"), userId: tag(x, "UserId"), arn: tag(x, "Arn"), path: tag(x, "Path"), createdAt: tag(x, "CreateDate"), passwordLastUsedAt: tag(x, "PasswordLastUsed") || null,
});
export const groupOf = (x: string) => ({ groupName: tag(x, "GroupName"), groupId: tag(x, "GroupId"), arn: tag(x, "Arn"), createdAt: tag(x, "CreateDate") });

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? "https://iam.amazonaws.com").replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { accept: "application/json" };
  let body = send.body;
  if (send.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(send.json);
  } else if (send.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = pairs(send.form).toString();
  }
  const { accessKeyId, secretAccessKey, sessionToken } = conn as Required<Conn>;
  Object.assign(headers, sign({ method, url: `${base}${path}`, headers, body: String(body), region: conn.region ?? "us-east-1", service: "iam", date: new Date() }, { accessKeyId, secretAccessKey, sessionToken }));
  const maybe = send.write ? "; the write may have happened" : "";
  for (let tries = 1; ; tries++) {
    let res: Response;
    let bytes: Uint8Array;
    try {
      res = await fetch(`${base}${path}${query ? `?${query}` : ""}`, {
        method,
        headers: { ...headers, ...send.headers },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e: any) {
      // Never the error's own message: it can carry the URL.
      throw fail("upstream_unavailable", `AWS IAM did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
    }
    // A 429 did nothing, so one short wait is safe even for a write that may not be sent twice.
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if (res.status === 429 && tries === 1 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = parse(bytes);
    const code = CODES[tag(new TextDecoder().decode(bytes), "Code")] ?? (res.ok ? null : refusedCode(res.status));
    if (!code) return { status: res.status, headers: res.headers, bytes, data };
    let said = String((tag(new TextDecoder().decode(bytes), "Message") || undefined) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.secretAccessKey, conn.sessionToken]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
