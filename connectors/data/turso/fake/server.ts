// A fake Turso (libSQL server) HTTP API on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the turso connection's url and authToken)
// It speaks Hrana over HTTP v2 as documented: POST /v2/pipeline {baton, requests: [{type: "execute", stmt} | {type:
// "batch", batch: {steps: [{stmt, condition?}]}} | {type: "close"}]} with `Authorization: Bearer <token>`, answering
// {baton: null, base_url: null, results: [{type: "ok", response} | {type: "error", error: {message, code}}]}. The SQL runs
// on a real in-memory SQLite (bun:sqlite), so rows, rowsAffected, rowids and constraint errors are SQLite's own.
import { Database, SQLiteError } from "bun:sqlite";
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-turso-token";

type Value = { type: string; value?: unknown; base64?: string };

const fromValue = (v: Value): any => {
  if (v.type === "integer") return BigInt(String(v.value));
  if (v.type === "float") return Number(v.value);
  if (v.type === "text") return String(v.value);
  if (v.type === "blob") return Buffer.from(String(v.base64), "base64");
  return null;
};

const toValue = (v: unknown): Value => {
  if (v === null || v === undefined) return { type: "null" };
  if (typeof v === "bigint") return { type: "integer", value: v.toString() };
  if (typeof v === "number") return Number.isInteger(v) ? { type: "integer", value: String(v) } : { type: "float", value: v };
  if (v instanceof Uint8Array) return { type: "blob", base64: Buffer.from(v).toString("base64") };
  return { type: "text", value: String(v) };
};

export function startFakeTurso() {
  const db = new Database(":memory:", { safeIntegers: true });

  function run(stmt: any) {
    const params: any = stmt.named_args
      ? Object.fromEntries(stmt.named_args.map((a: any) => [a.name, fromValue(a.value)]))
      : (stmt.args ?? []).map(fromValue);
    const q = db.query(String(stmt.sql));
    const cols = q.columnNames.map((name) => ({ name, decltype: null }));
    const rows = (q.values(params) as unknown[][]).map((r) => r.map(toValue));
    const [changes, rowid] = db.query("SELECT changes(), last_insert_rowid()").values()[0] as bigint[];
    const write = cols.length === 0;
    return {
      cols,
      rows,
      affected_row_count: write ? Number(changes) : 0,
      last_insert_rowid: write && rowid ? rowid.toString() : null,
      replication_index: null,
    };
  }

  const errorOf = (e: any) => ({ message: String(e?.message ?? e), code: e instanceof SQLiteError ? (e.code ?? "SQLITE_ERROR") : "SQLITE_ERROR" });

  function holds(cond: any, results: any[], errors: any[]): boolean {
    if (!cond) return true;
    switch (cond.type) {
      case "ok":
        return results[cond.step] != null;
      case "error":
        return errors[cond.step] != null;
      case "not":
        return !holds(cond.cond, results, errors);
      case "and":
        return cond.conds.every((c: any) => holds(c, results, errors));
      case "or":
        return cond.conds.some((c: any) => holds(c, results, errors));
      default:
        return false;
    }
  }

  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") === "Bearer not-a-jwt") return Response.json({ error: "JWT error: InvalidToken" }, { status: 400 });
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return new Response("Unauthorized: the JWT is invalid", { status: 401 });
    if (req.method !== "POST" || req.path !== "/v2/pipeline") return Response.json({ message: "Not found" }, { status: 404 });
    const results = (req.body?.requests ?? []).map((r: any) => {
      try {
        if (r.type === "close") return { type: "ok", response: { type: "close" } };
        if (r.type === "execute") return { type: "ok", response: { type: "execute", result: run(r.stmt) } };
        if (r.type === "batch") {
          const results: any[] = [];
          const errors: any[] = [];
          r.batch.steps.forEach((s: any, i: number) => {
            results[i] = null;
            errors[i] = null;
            if (!holds(s.condition, results, errors)) return;
            try {
              results[i] = run(s.stmt);
            } catch (e) {
              errors[i] = errorOf(e);
            }
          });
          return { type: "ok", response: { type: "batch", result: { step_results: results, step_errors: errors } } };
        }
        return { type: "error", error: { message: `unknown request ${r.type}`, code: "PROTOCOL" } };
      } catch (e) {
        return { type: "error", error: errorOf(e) };
      }
    });
    return Response.json({ baton: null, base_url: null, results });
  });
  return { ...fake, db };
}

if (import.meta.main) {
  const fake = startFakeTurso();
  console.log(`fake Turso on ${fake.url}  (authToken: ${FAKE_TOKEN})`);
}
