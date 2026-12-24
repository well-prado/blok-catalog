// Shared by the mysql nodes (ejected with them): one mysql2 pool per connection for the worker's life, values made
// JSON-safe, and the server's failures mapped to the catalog's common codes, never carrying the password.
import { createHash } from "node:crypto";
import mysql, { type Pool, type PoolConnection } from "mysql2/promise";

export type Conn = {
  host?: string;
  port?: number | string;
  user?: string;
  password?: string;
  database?: string;
  tls?: string; // verify (default), no-verify or off
  ca?: string;
};
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { mysql?: Conn } };
export type Row = Record<string, unknown>;

const CONNECT_TIMEOUT_MS = 10_000;
const pools = new Map<string, Pool>();

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function tlsOf(conn: Conn) {
  const mode = conn.tls || "verify";
  if (!["verify", "no-verify", "off"].includes(mode)) throw new Error("the mysql connection's tls must be verify, no-verify or off");
  if (mode === "off") return undefined;
  // A PEM bound from a shell often holds the two characters \n in place of a line break.
  return { rejectUnauthorized: mode === "verify", ...(conn.ca ? { ca: conn.ca.replaceAll("\\n", "\n") } : {}) };
}

function pool(ctx: Ctx): Pool {
  const conn = ctx.connections?.mysql;
  if (!conn?.host || !conn.user || !conn.database) throw new Error("the mysql connection needs the fields host, user and database");
  const key = JSON.stringify(conn);
  let found = pools.get(key);
  if (!found) {
    const ssl = tlsOf(conn);
    found = mysql.createPool({
      host: conn.host,
      port: Number(conn.port || 3306),
      user: conn.user,
      password: conn.password,
      database: conn.database,
      ssl,
      allowPublicKeyRetrieval: !ssl, // without TLS, MySQL 8's login needs the server's key sent in the clear
      connectionLimit: 10,
      connectTimeout: CONNECT_TIMEOUT_MS,
      dateStrings: true, // a DATETIME has no time zone: it stays the text MySQL holds
      supportBigNumbers: true, // an integer beyond 2^53 comes back as text
    });
    pools.set(key, found);
  }
  return found;
}

// A connection, or the `closed` error when none can be opened: nothing was asked of the server yet.
export async function open(ctx: Ctx, closed: string): Promise<PoolConnection> {
  const from = pool(ctx);
  try {
    return await from.getConnection();
  } catch (e) {
    throw failure(e, closed);
  }
}

// Lists and objects travel as JSON text (for a JSON column, JSON_TABLE or MEMBER OF).
export const bind = (params: unknown[] = []) =>
  params.map((v) => (v !== null && typeof v === "object" ? JSON.stringify(v) : (v as string | number | boolean | null)));

export const cells = (row: Row): Row =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Buffer.isBuffer(v) ? v.toString("base64") : v]));

// The statement's first word, past comments and parentheses. A /*! comment runs as SQL in MySQL, so it is not skipped.
export const verb = (sql: string) =>
  /^(?:\s|\(|--[^\n]*(?:\n|$)|#[^\n]*(?:\n|$)|\/\*(?![!M])[\s\S]*?\*\/)*([a-z]+)/i.exec(sql)?.[1]?.toLowerCase() ?? "";

// blok_once's key: a step key has no maximum length.
export const onceKey = (stepKey: string) => createHash("sha256").update(stepKey).digest("hex");

// `work` on the connection, stopped after `ms`, or as soon as the socket closes (a streamed result never says so).
export async function within<T>(ms: number, conn: PoolConnection, work: Promise<T>): Promise<T> {
  const socket = (conn as any).connection.stream;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = () => {};
  const late = new Promise<never>((_, reject) => {
    // A little later, so the server's own last words win.
    closed = () => void setTimeout(() => reject(Object.assign(new Error("closed"), { code: "PROTOCOL_CONNECTION_LOST" })), 50);
    socket.once("close", closed);
    timer = setTimeout(() => {
      reject(fail("timeout", `the statement did not finish in ${ms} ms`));
      conn.destroy(); // the server rolls back what was not committed
    }, ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    socket.off("close", closed);
    late.catch(() => {});
    work.catch(() => {});
  }
}

const codes = (code: string, ...numbers: number[]) => numbers.map((n) => [n, code] as const);
const KNOWN = new Map<number, string>([
  ...codes("unauthorized", 1045, 1698, 1862),
  ...codes("forbidden", 1044, 1142, 1143, 1227, 1370),
  ...codes("not_found", 1049, 1146, 1305),
  ...codes("conflict", 1022, 1062, 1169, 1216, 1217, 1451, 1452, 1586), // a unique or a foreign key
  ...codes("provider_rejected", 1644), // SIGNAL: a trigger's or a procedure's own refusal
  ...codes("timeout", 1969, 3024),
]);
// Too many connections, a shutdown, a killed query, a replica that takes no writes.
const NOT_NOW = new Set([1040, 1053, 1077, 1203, 1226, 1290, 1317, 1836, 1927]);
const LOCK_LOST = new Set([1205, 1213]);

// `lost` is the code for a lost connection or lock: what it means depends on what was already asked.
export function failure(e: any, lost = "upstream_unavailable"): Error {
  if (e?.code === "timeout" || !e?.code) return e; // ours, or a bug: an unexpected 500
  if (e.code === "HANDSHAKE_SSL_ERROR" || /certificate/i.test(String(e.message)))
    return new Error(`the mysql connection's TLS failed (${e.message}): set its ca field, or tls to no-verify`);
  const number = Number(e.errno);
  if (number >= 1000) {
    if (NOT_NOW.has(number) || LOCK_LOST.has(number)) return fail(lost, e.message);
    return fail(KNOWN.get(number) ?? "invalid_input", e.message);
  }
  return fail(lost, `MySQL did not answer (${e.code})`);
}
