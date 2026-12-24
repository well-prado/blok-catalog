// Shared by the pgvector nodes (ejected with them): one client of Bun's built-in SQL per URL for the worker's life, the
// metadata filter as SQL, and Postgres's failures as the catalog's common codes, never carrying the URL.
import { SQL } from "bun";

export type Ctx = { connections?: { pgvector?: { url?: string } } };
export type Filter = Record<string, string | number | boolean | string[]>;

const TIMEOUT_MS = 30_000;
const clients = new Map<string, SQL>();
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function client(ctx: Ctx): SQL {
  const url = ctx.connections?.pgvector?.url;
  if (!url || !/^postgres(ql)?:\/\//.test(url)) throw new Error("the pgvector connection needs the field url, a postgres:// one");
  let sql = clients.get(url);
  // prepare: false, because a pooler in transaction mode (Supabase's, PgBouncer) loses prepared statements.
  if (!sql) clients.set(url, (sql = new SQL(url, { max: 10, connectionTimeout: 10, idleTimeout: 60, prepare: false })));
  return sql;
}

// "schema.table" quoted; the pattern of the contract, checked again because it goes into the SQL.
export function tableOf(collection: string): string {
  if (!/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)?$/.test(collection)) throw fail("invalid_input", "collection is a table name, or schema.table");
  return collection.split(".").map((part) => `"${part}"`).join(".");
}

export type Run = (text: string, params?: unknown[]) => Promise<any>;

// `work` in one transaction, which ends with the step.
export async function transaction<T>(ctx: Ctx, mode: "READ ONLY" | "READ WRITE", work: (run: Run) => Promise<T>): Promise<T> {
  const sql = client(ctx);
  try {
    return (await sql.begin(mode, async (tx) => {
      await tx.unsafe(`SET LOCAL statement_timeout = ${TIMEOUT_MS}`);
      return work((text, params = []) => tx.unsafe(text, params as any[]));
    })) as T;
  } catch (e) {
    throw failure(e);
  }
}

// Every key must match: the value itself, or a list that holds it; a list matches when any of its values does.
export function where(filter: Filter | undefined, params: unknown[]): string {
  const tests = Object.entries(filter ?? {}).map(([key, value]) => {
    const each = (Array.isArray(value) ? value : [value]).flatMap((v) => [{ [key]: v }, { [key]: [v] }]);
    return `(${each.map((doc) => `metadata @> $${params.push(JSON.stringify(doc))}::text::jsonb`).join(" OR ")})`;
  });
  return tests.length ? tests.join(" AND ") : "true";
}

const KNOWN: [RegExp, string][] = [
  [/^28/, "unauthorized"], [/^42501$/, "forbidden"], [/^(42P01|3D000|3F000|42704)$/, "not_found"], [/^23/, "conflict"],
  [/^57014$/, "timeout"], [/^53300$/, "rate_limited"], [/^(08|40|53|55|57|58|XX)/, "upstream_unavailable"],
];

function failure(e: any): Error {
  const state = String(e?.errno ?? "");
  if (/^[0-9A-Z]{5}$/.test(state)) return fail(KNOWN.find(([pattern]) => pattern.test(state))?.[1] ?? "invalid_input", String(e.message));
  if (/^ERR_POSTGRES|^E[A-Z]+$|^Connection|^FailedToOpenSocket/.test(String(e?.code))) return fail("upstream_unavailable", `Postgres did not answer (${e.code})`);
  return e; // ours, or a bug: an unexpected 500
}
