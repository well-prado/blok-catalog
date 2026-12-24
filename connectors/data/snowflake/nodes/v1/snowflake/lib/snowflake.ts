// Shared by the snowflake nodes (ejected with them): the Snowflake SQL API (POST /api/v2/statements) over fetch, with
// no driver. It signs in with a token or a key pair, waits for a statement that is still running, reads the result's
// partitions and maps refusals to the catalog's common codes, never carrying a secret.
import { createHash, createPrivateKey, createPublicKey, createSign, randomUUID } from "node:crypto";

export type Conn = {
  account?: string;
  token?: string;
  tokenType?: string;
  user?: string;
  privateKey?: string;
  privateKeyPassphrase?: string;
  warehouse?: string;
  database?: string;
  schema?: string;
  role?: string;
  apiBase?: string;
};
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; attempt?: number | null; connections?: { snowflake?: Conn } };
type Column = { name: string; type: string; scale?: number | null };
export type Result = {
  statementHandle: string;
  resultSetMetaData?: { numRows?: number; rowType?: Column[]; partitionInfo?: unknown[] };
  data?: (string | null)[][];
  stats?: { numRowsInserted?: number; numRowsUpdated?: number; numRowsDeleted?: number };
};

const REQUEST_TIMEOUT_MS = 60_000;
const POLL_MS = [200, 500, 1000, 2000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) =>
  Object.assign(new Error(message), { code, ...waitOf(code, message) });

function connection(ctx: Ctx): Conn {
  const conn = ctx.connections?.snowflake;
  if (!conn?.account) throw new Error("the snowflake connection has no account field");
  if (!conn.token && !(conn.user && conn.privateKey)) throw new Error("the snowflake connection needs a token, or a user and its privateKey");
  return conn;
}

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");

// A key-pair JWT, as Snowflake documents it: the account without its region, in capitals, and the public key's SHA-256.
function keyPairJwt(conn: Conn): string {
  let key;
  try {
    key = createPrivateKey({ key: conn.privateKey!.replaceAll("\\n", "\n"), passphrase: conn.privateKeyPassphrase });
  } catch {
    throw new Error("the snowflake connection's privateKey is not a PEM private key, or its passphrase is wrong");
  }
  const print = createHash("sha256").update(createPublicKey(key).export({ type: "spki", format: "der" })).digest("base64");
  const account = conn.account!.includes(".global") ? conn.account!.split("-")[0]! : conn.account!.split(".")[0]!;
  const subject = `${account}.${conn.user}`.toUpperCase();
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: `${subject}.SHA256:${print}`, sub: subject, iat: now, exp: now + 3000 };
  const text = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${text}.${createSign("RSA-SHA256").update(text).sign(key).toString("base64url")}`;
}

function headers(conn: Conn): Record<string, string> {
  const type = conn.token ? conn.tokenType : "KEYPAIR_JWT"; // without the header, Snowflake reads the token's kind itself
  return {
    authorization: `Bearer ${conn.token ?? keyPairJwt(conn)}`,
    ...(type ? { "x-snowflake-authorization-token-type": type } : {}),
    accept: "application/json",
    "content-type": "application/json",
    "user-agent": "blok-catalog-snowflake/1",
  };
}

// Snowflake's error code and SQLSTATE as a common code.
function refused(status: number, data: any): string {
  const code = String(data?.code ?? "");
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 408) return "timeout";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  if (code === "002003" || code === "002043") return "not_found"; // does not exist, or this role may not see it
  if (code === "003001" || data?.sqlState === "42501") return "forbidden";
  if (code === "000630") return "timeout"; // STATEMENT_TIMEOUT_IN_SECONDS
  if (code === "090073") return "quota_exceeded"; // a resource monitor stopped the warehouse
  if (code === "000625" || code === "000628") return "conflict"; // the statement was aborted by a lock or a deadlock
  return "invalid_input";
}

async function call(conn: Conn, method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
  const account = conn.account!.replaceAll("_", "-"); // a host name takes no underscore
  const base = (conn.apiBase ?? `https://${account}.snowflakecomputing.com`).replace(/\/+$/, "");
  let status: number;
  let data: any = null;
  let retryAfter: string | null;
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: headers(conn),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    status = res.status;
    retryAfter = res.headers.get("retry-after");
    const text = await res.text();
    try {
      data = JSON.parse(text);
    } catch {
      // a proxy's HTML page
    }
  } catch (e: any) {
    if (!e?.code && !["TimeoutError", "AbortError", "TypeError"].includes(e?.name)) throw e; // a bad key: our own error
    throw fail("upstream_unavailable", `Snowflake did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  if (status === 200 || status === 202) return { status, data };
  const said = String(data?.message ?? `HTTP ${status}`).slice(0, 500);
  throw fail(refused(status, data), status === 429 && retryAfter ? `${said} (retry after ${retryAfter} s)` : said);
}

const bindings = (params: unknown[] = []) =>
  Object.fromEntries(
    params.map((v, i) => {
      const type = typeof v === "boolean" ? "BOOLEAN" : typeof v !== "number" ? "TEXT" : Number.isInteger(v) ? "FIXED" : "REAL";
      return [String(i + 1), { type, value: v === null ? null : typeof v === "object" ? JSON.stringify(v) : String(v) }];
    }),
  );

// The request id a step sends on every start, a UUID made from its key: Snowflake runs a repeated one only if it had not.
export const requestId = (stepKey?: string | null) => {
  if (!stepKey) return randomUUID();
  const h = createHash("sha256").update(stepKey).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

export async function run(ctx: Ctx, sql: string, params: unknown[] | undefined, timeoutMs: number, id: string, again: boolean): Promise<Result> {
  const conn = connection(ctx);
  const until = Date.now() + timeoutMs;
  const { warehouse, database, schema, role } = conn;
  const body = {
    statement: sql, timeout: Math.ceil(timeoutMs / 1000), warehouse, database, schema, role,
    ...(params?.length ? { bindings: bindings(params) } : {}),
  };
  let { status, data } = await call(conn, "POST", `/api/v2/statements?requestId=${id}${again ? "&retry=true" : ""}`, body);
  for (let i = 0; status === 202; i++) {
    const wait = POLL_MS[Math.min(i, POLL_MS.length - 1)]!;
    if (Date.now() + wait > until) throw fail("timeout", `the statement is still running (${data.statementHandle})`);
    await sleep(wait);
    // While a statement runs, a 429 on its status says "still running" too.
    ({ status, data } = await call(conn, "GET", `/api/v2/statements/${data.statementHandle}`).catch((e) =>
      e?.code === "rate_limited" ? { status: 202, data } : Promise.reject(e)));
  }
  return data;
}

// Every value comes as text; the column's type gives it back. Times keep milliseconds.
function cell(value: string | null, column: Column): unknown {
  if (value === null || value === undefined) return null;
  const ms = () => new Date(Math.round(Number(value.split(" ")[0]) * 1000)).toISOString();
  switch (column.type.toLowerCase()) {
    case "fixed": {
      const n = Number(value);
      return column.scale || !Number.isSafeInteger(n) ? value : n; // a decimal stays exact, as text
    }
    case "real": return Number.isFinite(Number(value)) ? Number(value) : value; // NaN and inf stay text
    case "boolean": return value === "true" || value === "1";
    case "date": return new Date(Number(value) * 86_400_000).toISOString().slice(0, 10);
    case "time": return ms().slice(11, 23);
    case "timestamp_ltz": case "timestamp_ntz": case "timestamp_tz": return ms();
    case "variant": case "object": case "array":
      try {
        return JSON.parse(value);
      } catch {
        return value; // VARIANT's undefined and NaN are not JSON
      }
    default: return value;
  }
}

export async function rowsOf(ctx: Ctx, result: Result, max: number): Promise<{ rows: unknown[]; truncated: boolean }> {
  const columns = result.resultSetMetaData?.rowType ?? [];
  const partitions = result.resultSetMetaData?.partitionInfo?.length ?? 1;
  const data = [...(result.data ?? [])];
  for (let p = 1; p < partitions && data.length <= max; p++) {
    const next = await call(connection(ctx), "GET", `/api/v2/statements/${result.statementHandle}?partition=${p}`);
    for (const row of next.data?.data ?? []) data.push(row);
  }
  return {
    rows: data.slice(0, max).map((r) => Object.fromEntries(columns.map((c, i) => [c.name, cell(r[i] ?? null, c)]))),
    truncated: data.length > max,
  };
}
