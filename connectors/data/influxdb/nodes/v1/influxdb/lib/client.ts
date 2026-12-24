// The influxdb nodes' one call to InfluxDB: the credential from the step's `influxdb` connection, a timeout, and
// its refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { url?: string; token?: string; org?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { influxdb?: Conn } };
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
  const conn = ctx.connections?.influxdb;
  if (!conn?.url) throw new Error("the influxdb connection has no url field");
  if (!conn?.token) throw new Error("the influxdb connection has no token field");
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

// InfluxQL's errors come inside an HTTP 200.
const classify = (status: number, data: any): string | null => {
  const error = status === 200 ? data?.results?.[0]?.error : undefined;
  return !error ? null : /not found/i.test(error) ? "not_found" : "invalid_input";
};

export type Point = { measurement: string; tags?: Record<string, string>; fields: Record<string, unknown>; time: string };
const escape = (text: string) => text.replace(/[\n\r]/g, " ").replace(/([,= \\])/g, "\\$1");

// InfluxDB's line protocol. A number is a float unless its field is named in integers: a field keeps the type of its first write.
export function lineOf(p: Point, integers: string[] = []) {
  const time = Date.parse(p.time);
  if (Number.isNaN(time)) throw fail("invalid_input", `${p.time} is not an ISO time`);
  const value = (name: string, v: unknown) => {
    if (typeof v === "number" && !integers.includes(name)) return String(v);
    if (typeof v === "number" && Number.isSafeInteger(v)) return `${v}i`;
    if (typeof v === "boolean") return String(v);
    if (typeof v === "string") return `"${v.replace(/(["\\])/g, "\\$1")}"`;
    throw fail("invalid_input", `${name} takes a number, a text or a boolean${integers.includes(name) ? ", and a whole one: it is in integers" : ""}`);
  };
  const fields = Object.entries(p.fields).filter(([, v]) => v !== null && v !== undefined);
  if (!fields.length) throw fail("invalid_input", "a point needs at least one field with a value");
  const tags = Object.entries(p.tags ?? {}).filter(([, v]) => v !== "").map(([k, v]) => `,${escape(k)}=${escape(v)}`).join("");
  return `${escape(p.measurement)}${tags} ${fields.map(([k, v]) => `${escape(k)}=${value(k, v)}`).join(",")} ${time}`;
}

const cells = (line: string) => {
  const out: string[] = [];
  for (const [, quoted, plain] of line.matchAll(/(?:"((?:[^"]|"")*)"|([^,]*))(?:,|$)/g)) out.push(quoted !== undefined ? quoted.replaceAll('""', '"') : plain!);
  return out;
};

// Flux answers CSV: tables one after the other, each with a line of types and a line of names.
export function fluxRows(csv: string) {
  const rows: Record<string, unknown>[] = [];
  let types: string[] = [], names: string[] | null = null;
  for (const line of csv.replace(/\r\n/g, "\n").match(/(?:[^"\n]|"(?:[^"]|"")*")+/g) ?? []) {
    const cell = cells(line);
    if (cell[0] === "#datatype") { types = cell; names = null; continue; }
    if (!names) {
      if (cell[1] === "error") throw fail("invalid_input", "the Flux query failed while it ran");
      names = cell;
      continue;
    }
    rows.push(Object.fromEntries(names.flatMap((name, i) => {
      if (!name || name === "result") return [];
      const v = cell[i] ?? "", type = types[i];
      return [[name, v === "" ? (type === "string" ? "" : null) : type === "boolean" ? v === "true" : /^(long|unsignedLong|double)$/.test(type ?? "") && Number.isFinite(Number(v)) ? Number(v) : v]];
    })));
  }
  return rows;
}

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.url!).replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: `Token ${conn.token}`, accept: "application/json" };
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
      throw fail("upstream_unavailable", `InfluxDB did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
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
    let said = String((data?.results?.[0]?.error ?? data?.message ?? data?.error ?? (new TextDecoder().decode(bytes).trim() || undefined)) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.token]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
