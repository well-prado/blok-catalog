// The neo4j nodes' one call to Neo4j: the credential from the step's `neo4j` connection, a timeout, and its
// refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { url?: string; username?: string; password?: string; database?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { neo4j?: Conn } };
export type Send = {
  query?: Record<string, unknown>; // undefined values are left out
  json?: unknown;
  form?: Record<string, unknown>;
  body?: BodyInit;
  headers?: Record<string, string>;
  write?: boolean; // the service takes no idempotency key: a lost answer may hide a write that happened
};
export type Answer = { status: number; headers: Headers; bytes: Uint8Array; data: any };

const TIMEOUT_MS = 60_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connection(ctx: Ctx): Conn {
  const conn = ctx.connections?.neo4j;
  if (!conn?.url) throw new Error("the neo4j connection has no url field");
  if (!conn?.username) throw new Error("the neo4j connection has no username field");
  if (!conn?.password) throw new Error("the neo4j connection has no password field");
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

// The error's own code says more than its HTTP status, and an error can also come inside a 202.
const classify = (status: number, data: any): string | null => {
  const code = String(data?.errors?.[0]?.code ?? "");
  if (!code) return null;
  if (/ConstraintValidationFailed|ConstraintViolation/.test(code)) return "conflict";
  if (/Security\.Forbidden/.test(code)) return "forbidden";
  if (/TransientError/.test(code)) return "upstream_unavailable"; // a deadlock, a leader change: nothing was committed
  return status < 300 ? "invalid_input" : null;
};

export async function cypher(ctx: Ctx, statement: string, parameters?: Record<string, unknown>, accessMode: "READ" | "WRITE" = "WRITE") {
  const { data } = await call(ctx, "POST", `/db/${encodeURIComponent(connection(ctx).database ?? "neo4j")}/query/v2`, {
    json: { statement, parameters, accessMode, includeCounters: true }, write: accessMode === "WRITE",
  });
  const { fields, values } = data.data as { fields: string[]; values: unknown[][] };
  const c = data.counters ?? {};
  return {
    rows: values.map((row) => Object.fromEntries(fields.map((f, i) => [f, row[i]]))),
    changes: { nodesCreated: c.nodesCreated ?? 0, nodesDeleted: c.nodesDeleted ?? 0, relationshipsCreated: c.relationshipsCreated ?? 0, relationshipsDeleted: c.relationshipsDeleted ?? 0, propertiesSet: c.propertiesSet ?? 0 },
  };
}

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.url!).replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: `Basic ${Buffer.from(`${conn.username}:${conn.password}`).toString("base64")}`, accept: "application/json" };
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
      throw fail("upstream_unavailable", `Neo4j did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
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
    let said = String((data?.errors?.[0]?.message) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.password]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
