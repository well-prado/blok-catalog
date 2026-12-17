// A fake Supabase project on the shared fake-http kit, for this connector's tests: PostgREST under /rest/v1 (one
// table, todos, primary key id) and Storage uploads under /storage/v1/object (one bucket, avatars).
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the supabase connection's url and serviceKey)
// Answers follow Supabase's documented shapes: PostgREST errors are {code, details, hint, message}; Storage answers
// most failures with HTTP 400 and the real status in the body's statusCode ("404", "409"); the API gateway answers a
// wrong key with 401 {message: "Invalid API key"}.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-supabase-service-key";
export const TAKEN_OBJECT = "avatars/taken.txt"; // already in Storage

const SEED = [
  { id: 1, title: "Buy milk & eggs", done: false, owner: "ada" },
  { id: 2, title: "Write tests", done: true, owner: "ada" },
  { id: 3, title: "Ship it", done: false, owner: "bob" },
];
const COLUMNS: Record<string, string[]> = { todos: ["id", "title", "done", "owner"] };
const BUCKETS = new Set(["avatars"]);
const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

type Row = Record<string, any>;
type StoredObject = { id: string; body: unknown; contentType: string | null };

const json = (status: number, body: unknown) => Response.json(body, { status });
const pgrst = (status: number, code: string, message: string, details: string | null = null) =>
  json(status, { code, details, hint: null, message });
const storageError = (statusCode: string, error: string, message: string) => json(400, { statusCode, error, message });

const compare = (a: unknown, b: string) =>
  typeof a === "number" ? a - Number(b) : String(a) < b ? -1 : String(a) > b ? 1 : 0;

function keep(op: string, value: unknown, arg: string): boolean {
  switch (op) {
    case "eq": return compare(value, arg) === 0;
    case "neq": return compare(value, arg) !== 0;
    case "gt": return compare(value, arg) > 0;
    case "gte": return compare(value, arg) >= 0;
    case "lt": return compare(value, arg) < 0;
    case "lte": return compare(value, arg) <= 0;
    case "is": return arg === "null" ? value === null : String(value) === arg;
    default: return arg.slice(1, -1).split(",").includes(String(value)); // in.(a,b)
  }
}

export function startFakeSupabase() {
  let tables: Record<string, Row[]> = {};
  const objects = new Map<string, StoredObject>();
  const seed = () => {
    tables = { todos: SEED.map((r) => ({ ...r })) };
    objects.clear();
    objects.set(TAKEN_OBJECT, { id: "00000000-0000-4000-8000-000000000001", body: "old", contentType: "text/plain" });
  };
  seed();

  function select(req: Recorded, name: string, cols: string[]) {
    let rows = tables[name]!;
    for (const [col, raw] of req.query) {
      if (RESERVED.has(col)) continue;
      if (!cols.includes(col)) return pgrst(400, "42703", `column ${name}.${col} does not exist`);
      const m = /^(eq|neq|gt|gte|lt|lte|is|in)\.(.*)$/s.exec(raw);
      if (!m) return pgrst(400, "PGRST100", `"failed to parse filter (${raw})" (line 1, column 1)`);
      rows = rows.filter((r) => keep(m[1]!, r[col], m[2]!));
    }
    for (const part of (req.query.get("order") ?? "").split(",").filter(Boolean).reverse()) {
      const [col, dir] = part.split(".");
      if (!cols.includes(col!)) return pgrst(400, "42703", `column ${name}.${col} does not exist`);
      rows = [...rows].sort((a, b) => (dir === "desc" ? -1 : 1) * compare(a[col!], String(b[col!])));
    }
    const limit = req.query.get("limit");
    if (limit !== null) rows = rows.slice(0, Number(limit));
    const picked = (req.query.get("select") ?? "*").split(",");
    for (const c of picked) if (c !== "*" && !cols.includes(c)) return pgrst(400, "42703", `column ${name}.${c} does not exist`);
    return json(200, picked.includes("*") ? rows : rows.map((r) => Object.fromEntries(picked.map((c) => [c, r[c]]))));
  }

  // One INSERT statement: all rows land or none do.
  function write(req: Recorded, name: string, cols: string[]) {
    if (!req.body || typeof req.body !== "object") return pgrst(400, "PGRST102", "Empty or invalid json");
    const rows: Row[] = Array.isArray(req.body) ? req.body : [req.body];
    const prefer = req.headers.get("prefer") ?? "";
    const merge = prefer.includes("resolution=merge-duplicates");
    if (merge && (req.query.get("on_conflict") ?? "id") !== "id")
      return pgrst(400, "42P10", "there is no unique or exclusion constraint matching the ON CONFLICT specification");
    const next = tables[name]!.map((r) => ({ ...r }));
    let nextId = Math.max(0, ...next.map((r) => r.id)) + 1;
    const out: Row[] = [];
    for (const row of rows) {
      for (const k of Object.keys(row))
        if (!cols.includes(k)) return pgrst(400, "PGRST204", `Could not find the '${k}' column of '${name}' in the schema cache`);
      const id = row.id ?? nextId++;
      const at = next.findIndex((r) => r.id === id);
      if (at >= 0 && !merge)
        return pgrst(409, "23505", `duplicate key value violates unique constraint "${name}_pkey"`, `Key (id)=(${id}) already exists.`);
      const merged = at >= 0 ? { ...next[at], ...row } : { title: null, done: false, owner: null, ...row, id };
      if (merged.title === null)
        return pgrst(400, "23502", `null value in column "title" of relation "${name}" violates not-null constraint`);
      if (at >= 0) next[at] = merged;
      else next.push(merged);
      out.push(merged);
    }
    tables[name] = next;
    return prefer.includes("return=representation") ? json(201, out) : new Response(null, { status: 201 });
  }

  function upload(req: Recorded, bucket: string, path: string) {
    if (!BUCKETS.has(bucket)) return storageError("404", "Bucket not found", "Bucket not found");
    const key = `${bucket}/${path}`;
    if (objects.has(key) && req.headers.get("x-upsert") !== "true")
      return storageError("409", "Duplicate", "The resource already exists");
    const id = objects.get(key)?.id ?? crypto.randomUUID();
    objects.set(key, { id, body: req.body, contentType: req.headers.get("content-type") });
    return json(200, { Key: key, Id: id });
  }

  const fake = startFakeHttp((req) => {
    if (req.headers.get("apikey") !== FAKE_KEY || req.headers.get("authorization") !== `Bearer ${FAKE_KEY}`)
      return json(401, { message: "Invalid API key", hint: "Double check your Supabase `anon` or `service_role` API key." });
    const rest = /^\/rest\/v1\/([^/]+)$/.exec(req.path);
    if (rest) {
      const name = decodeURIComponent(rest[1]!);
      const cols = COLUMNS[name];
      if (!cols) return pgrst(404, "PGRST205", `Could not find the table 'public.${name}' in the schema cache`);
      if (req.method === "GET") return select(req, name, cols);
      if (req.method === "POST") return write(req, name, cols);
    }
    const obj = /^\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(req.path);
    if (obj && req.method === "POST") return upload(req, decodeURIComponent(obj[1]!), decodeURIComponent(obj[2]!));
    return json(404, { message: "no Route matched with those values" });
  });

  return {
    ...fake,
    table: (name: string) => tables[name]!,
    objects,
    reset: () => {
      fake.reset();
      seed();
    },
  };
}

if (import.meta.main) {
  const fake = startFakeSupabase();
  console.log(`fake Supabase on ${fake.url}  (serviceKey: ${FAKE_KEY})`);
}
