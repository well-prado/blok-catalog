// A fake Sanity HTTP API (one project, one dataset) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the sanity connection's apiBase and token)
// Answers follow Sanity's documented shapes: GET or POST /v{version}/data/query/{dataset} → {query, result, ms};
// POST /v{version}/data/mutate/{dataset} {mutations} → {transactionId, results: [{id, operation}]}; errors as
// {error: {description, type}} or {statusCode, error, message}. GROQ is far too big to fake: it knows the few queries
// the tests send (all of a _type, one document by _id, count of a _type), each with literal or $param values.
import { startFakeHttp } from "../../../../kit/fake-http";

export const TOKEN = "fake-sanity-token";
export const PROJECT_ID = "fakeproj";
export const DATASET = "production";

type Doc = Record<string, any> & { _id: string; _type: string };

const queryError = (description: string) => Response.json({ error: { description, type: "queryParseError" } }, { status: 400 });
const mutationError = (status: number, description: string, type = "mutationError") =>
  Response.json({ error: { description, type } }, { status });

export function startFakeSanity() {
  const docs = new Map<string, Doc>();
  let tx = 0;

  function value(raw: string, params: Record<string, unknown>) {
    if (raw.startsWith("$")) return params[raw.slice(1)];
    return JSON.parse(raw);
  }

  function run(query: string, params: Record<string, unknown>): unknown {
    const q = query.replace(/\s+/g, " ").trim();
    const drafts = (d: Doc) => !d._id.startsWith("drafts.");
    let m = /^\*\[_type == ("[^"]*"|\$\w+)\]( \| order\(_id\))?$/.exec(q);
    if (m) {
      const type = value(m[1]!, params);
      return [...docs.values()].filter((d) => drafts(d) && d._type === type).sort((a, b) => a._id.localeCompare(b._id));
    }
    m = /^\*\[_id == ("[^"]*"|\$\w+)\]\[0\]$/.exec(q);
    if (m) return docs.get(String(value(m[1]!, params))) ?? null;
    m = /^count\(\*\[_type == ("[^"]*"|\$\w+)\]\)$/.exec(q);
    if (m) return [...docs.values()].filter((d) => drafts(d) && d._type === value(m![1]!, params)).length;
    return undefined;
  }

  function mutate(mutations: any[], dryRun: boolean) {
    const next = new Map(docs);
    const results: { id: string; operation: string }[] = [];
    for (const m of mutations) {
      const [kind, arg] = Object.entries(m)[0] as [string, any];
      if (kind === "create" || kind === "createOrReplace" || kind === "createIfNotExists") {
        const id = arg._id ?? `gen-${tx}-${results.length}`;
        if (!arg._type) return mutationError(400, `Document is missing required field "_type"`, "validationError");
        if (next.has(id) && kind === "create") return mutationError(409, `Document by ID "${id}" already exists`);
        if (next.has(id) && kind === "createIfNotExists") {
          results.push({ id, operation: "none" });
          continue;
        }
        results.push({ id, operation: next.has(id) ? "update" : "create" });
        next.set(id, { ...arg, _id: id, _rev: `r${tx}` });
      } else if (kind === "delete") {
        next.delete(arg.id);
        results.push({ id: arg.id, operation: "delete" });
      } else if (kind === "patch") {
        const doc = next.get(arg.id);
        if (!doc) return mutationError(404, `Document by ID "${arg.id}" not found`, "documentNotFoundError");
        if (arg.ifRevisionID && arg.ifRevisionID !== doc._rev) return mutationError(409, `Document by ID "${arg.id}" has unexpected revision ID`);
        const updated = { ...doc, ...(arg.set ?? {}), _rev: `r${tx}` };
        for (const k of arg.unset ?? []) delete updated[k];
        for (const [k, v] of Object.entries(arg.inc ?? {})) updated[k] = (Number(updated[k]) || 0) + Number(v);
        next.set(arg.id, updated);
        results.push({ id: arg.id, operation: "update" });
      }
    }
    if (!dryRun) {
      docs.clear();
      for (const [k, v] of next) docs.set(k, v);
    }
    return Response.json({ transactionId: `tx-${tx++}`, results });
  }

  const fake = startFakeHttp((req) => {
    const auth = req.headers.get("authorization");
    if (auth && auth !== `Bearer ${TOKEN}`) return Response.json({ statusCode: 401, error: "Unauthorized", message: "Session not found" }, { status: 401 });
    const m = /^\/v([^/]+)\/data\/(query|mutate)\/([^/]+)$/.exec(req.path);
    if (!m) return Response.json({ statusCode: 404, error: "Not Found", message: "Not found" }, { status: 404 });
    if (m[3] !== DATASET) return Response.json({ statusCode: 404, error: "Not Found", message: `Dataset "${m[3]}" not found for project ID "${PROJECT_ID}"` }, { status: 404 });
    if (m[2] === "query") {
      let query: string;
      let params: Record<string, unknown> = {};
      if (req.method === "POST") ({ query, params = {} } = req.body ?? {});
      else {
        query = req.query.get("query") ?? "";
        for (const [k, v] of req.query) if (k.startsWith("$")) params[k.slice(1)] = JSON.parse(v);
      }
      const result = run(query, params);
      if (result === undefined) return queryError(`expected '}' following object body`);
      return Response.json({ query, result, ms: 3 });
    }
    if (req.method !== "POST") return Response.json({ statusCode: 405, error: "Method Not Allowed", message: "POST only" }, { status: 405 });
    if (!auth) return Response.json({ statusCode: 403, error: "Forbidden", message: "Insufficient permissions; permission \"create\" required" }, { status: 403 });
    return mutate(req.body?.mutations ?? [], req.query.get("dryRun") === "true");
  });
  return { ...fake, docs };
}

if (import.meta.main) {
  const fake = startFakeSanity();
  console.log(`fake Sanity on ${fake.url}  (projectId ${PROJECT_ID}, dataset ${DATASET}, token ${TOKEN})`);
}
