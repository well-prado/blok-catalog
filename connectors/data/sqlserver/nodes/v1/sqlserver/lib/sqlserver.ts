// Shared by the sqlserver nodes (ejected with them): one mssql pool per connection for the worker's life, values made
// JSON-safe, and the server's failures mapped to the catalog's common codes, never carrying the password.
import { createHash } from "node:crypto";
import sql from "mssql";

export type Conn = {
  host?: string;
  port?: number | string;
  user?: string;
  password?: string;
  database?: string;
  tls?: string; // verify (default), no-verify or off
  ca?: string;
};
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { sqlserver?: Conn } };
export type Row = Record<string, unknown>;

const CONNECT_TIMEOUT_MS = 10_000;
const pools = new Map<string, Promise<sql.ConnectionPool>>();

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function config(conn: Conn): sql.config {
  if (!conn.host || !conn.user || !conn.database) throw new Error("the sqlserver connection needs the fields host, user and database");
  const mode = conn.tls || "verify";
  if (!["verify", "no-verify", "off"].includes(mode)) throw new Error("the sqlserver connection's tls must be verify, no-verify or off");
  return {
    server: conn.host,
    port: Number(conn.port || 1433),
    user: conn.user,
    password: conn.password,
    database: conn.database,
    connectionTimeout: CONNECT_TIMEOUT_MS,
    pool: { max: 10, min: 0 },
    options: {
      encrypt: mode !== "off",
      trustServerCertificate: mode !== "verify",
      useUTC: true,
      abortTransactionOnError: true, // XACT_ABORT: a failed statement leaves nothing of its batch behind
      // A PEM bound from a shell often holds the two characters \n in place of a line break.
      ...(conn.ca ? { cryptoCredentialsDetails: { ca: conn.ca.replaceAll("\\n", "\n") } } : {}),
    },
  };
}

// A transaction, or the `closed` error when none can be opened: nothing was asked of the server yet.
export async function begin(ctx: Ctx, closed: string): Promise<sql.Transaction> {
  const conn = ctx.connections?.sqlserver ?? {};
  const settings = config(conn);
  const key = JSON.stringify(conn);
  let pool = pools.get(key);
  if (!pool) {
    const opening = new sql.ConnectionPool(settings);
    opening.on("error", () => {}); // an idle connection that drops: the pool opens another
    pool = opening.connect();
    pools.set(key, pool);
    pool.catch(() => pools.delete(key));
  }
  try {
    const tx = new sql.Transaction(await pool);
    tx.on("error" as any, () => {});
    await tx.begin();
    return tx;
  } catch (e) {
    throw failure(e, closed);
  }
}

// A request with its named parameters. Lists and objects travel as JSON text (for OPENJSON).
export function request(tx: sql.Transaction, params: Record<string, unknown>, timeoutMs: number) {
  const req = new sql.Request(tx) as sql.Request & { overrides?: object };
  req.overrides = { requestTimeout: timeoutMs };
  for (const [name, value] of Object.entries(params)) {
    if (!/^[A-Za-z_]\w*$/.test(name)) throw fail("invalid_input", `"${name}" is not a parameter name`);
    req.input(name, value !== null && typeof value === "object" ? JSON.stringify(value) : value);
  }
  return req;
}

// A cell as JSON: bytes in base64; DATE and TIME as their own text, other times in ISO 8601.
function cell(value: unknown, declaration: string): unknown {
  if (Buffer.isBuffer(value)) return value.toString("base64");
  if (Array.isArray(value)) return value.map((v) => cell(v, declaration)); // columns that share a name
  if (!(value instanceof Date)) return value;
  const iso = value.toISOString();
  return declaration === "date" ? iso.slice(0, 10) : declaration === "time" ? iso.slice(11, 23) : iso;
}
export function cells(row: Row, columns: Record<string, any>): Row {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, cell(v, typeName(columns?.[k]?.type))]));
}
const typeName = (type: any) => String(type?.declaration ?? type?.name ?? "").toLowerCase();

// blok_once's key: a step key has no maximum length.
export const onceKey = (stepKey: string) => createHash("sha256").update(stepKey).digest("hex");

export const undo = (tx: sql.Transaction) => tx.rollback().catch(() => {}); // already aborted, or the connection is gone

const codes = (code: string, ...numbers: number[]) => numbers.map((n) => [n, code] as const);
const KNOWN = new Map<number, string>([
  ...codes("unauthorized", 18452, 18456),
  ...codes("forbidden", 229, 230, 262, 297, 300, 916, 15247),
  ...codes("not_found", 208, 2812, 4060),
  ...codes("conflict", 547, 2601, 2627), // a foreign key or check, a unique index, a primary or unique key
]);
// A killed session, a shutdown, a failover, and Azure SQL's documented transient errors.
const NOT_NOW = new Set([233, 596, 983, 3906, 4221, 6005, 10053, 10054, 10060, 10928, 10929, 40143, 40197, 40501, 40613, 42108, 42109, 49918, 49919, 49920]);
const LOCK_LOST = new Set([1205, 1222]);

// `lost` is the code for a lost connection or lock: what it means depends on what was already asked.
export function failure(e: any, lost = "upstream_unavailable"): Error {
  const said = String(e?.message ?? "");
  if (/certificate/i.test(said) && e?.code === "ESOCKET")
    return new Error(`the sqlserver connection's TLS failed (${said}): set its ca field, or tls to no-verify`);
  if (e?.code === "EREQUEST") {
    const number = Number(e.number);
    if (NOT_NOW.has(number) || LOCK_LOST.has(number)) return fail(lost, said);
    if (number >= 50_000) return fail("provider_rejected", said); // THROW or RAISERROR: the database's own refusal
    if (!number) return fail(lost, `SQL Server did not answer (${e.code})`);
    return fail(KNOWN.get(number) ?? "invalid_input", said);
  }
  if (e?.code === "ELOGIN") return fail("unauthorized", said);
  if (e?.code === "ETIMEOUT" && e?.name === "RequestError") return fail("timeout", "the statement did not finish in time");
  if (["EPARAM", "EARGS", "EINJECT"].includes(e?.code)) return fail("invalid_input", said);
  if (typeof e?.code === "string" && /^E[A-Z]+$/.test(e.code)) return fail(lost, `SQL Server did not answer (${e.code})`);
  return e; // ours, or a bug: an unexpected 500
}
