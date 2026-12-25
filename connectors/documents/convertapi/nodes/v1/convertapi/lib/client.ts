// The convertapi nodes' one call to ConvertAPI: the credential from the step's `convertapi` connection, a timeout,
// and its refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { apiToken?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { convertapi?: Conn } };
export type Send = {
  query?: Record<string, unknown>; // undefined values are left out
  json?: unknown;
  form?: Record<string, unknown>;
  body?: BodyInit;
  headers?: Record<string, string>;
  write?: boolean; // the service takes no idempotency key: a lost answer may hide a write that happened
};
export type Answer = { status: number; headers: Headers; bytes: Uint8Array; data: any };

const TIMEOUT_MS = 300_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connection(ctx: Ctx): Conn {
  const conn = ctx.connections?.convertapi;
  if (!conn?.apiToken) throw new Error("the convertapi connection has no apiToken field");
  return conn;
}

// A refused request's HTTP status as the catalog's common code.
const refusedCode = (status: number) =>
  status === 400 || status === 413 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 402 ? "quota_exceeded"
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

// ConvertAPI answers 500 also when the file is at fault: its own Code tells.
const FILE_AT_FAULT = [5002, 5003, 5004, 5005, 5006, 5007, 5008, 5009, 50013, 50014, 50015, 50016, 50020, 50021, 50022, 50030];
const classify = (status: number, data: any): string | null => {
  const code = Number(data?.Code);
  if (code === 4030) return "quota_exceeded";
  if (status === 415 || FILE_AT_FAULT.includes(code)) return "invalid_input";
  if (code === 5000 || code === 5001) return "provider_rejected"; // it tried and could not: the same again would end alike
  return null;
};

type Source = { url?: string; filename?: string; contentBase64?: string; options?: Record<string, unknown> };
export const formOf = (input: Source) => {
  if (Boolean(input.url) === Boolean(input.contentBase64)) throw fail("invalid_input", "give either url or contentBase64");
  if (input.contentBase64 && !input.filename) throw fail("invalid_input", "contentBase64 needs a filename");
  const form = new FormData();
  for (const [k, v] of Object.entries(input.options ?? {})) form.append(k, String(v));
  return form;
};
// A web page goes as Url; any other file as File, by address or by content.
export const addFile = (form: FormData, from: string, input: Source) => {
  if (input.url) form.append(from === "web" ? "Url" : "File", input.url);
  else form.append("File", new Blob([Buffer.from(input.contentBase64!, "base64")]), input.filename);
  return form;
};
export const filesOf = (data: any) =>
  (data?.Files ?? []).map((f: any) => ({ filename: f.FileName, size: f.FileSize ?? 0, url: f.Url ?? null, contentBase64: f.FileData ?? null }));

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? "https://v2.convertapi.com").replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: `Bearer ${conn.apiToken}`, accept: "application/json" };
  let body = send.body;
  if (send.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(send.json);
  } else if (send.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = pairs(send.form).toString();
  }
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
      throw fail("upstream_unavailable", `ConvertAPI did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
    }
    // A 429 did nothing, so one short wait is safe even for a write that may not be sent twice.
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if (res.status === 429 && tries === 1 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = parse(bytes);
    const code = classify(res.status, data) ?? (res.ok ? null : refusedCode(res.status));
    if (!code) return { status: res.status, headers: res.headers, bytes, data };
    let said = String((data?.Message && [data.Message, data.InvalidParameters && JSON.stringify(data.InvalidParameters)].filter(Boolean).join(" ")) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.apiToken]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
