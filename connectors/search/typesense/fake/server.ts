// A fake Typesense (documents import, search, delete by filter) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the typesense connection's apiBase and apiKey)
// Answers follow Typesense's documented shapes: import answers 200 with one JSON line per document ({"success": true}
// or {"success": false, "error", "document"}); search {found, out_of, page, hits[{document, highlights, text_match}],
// facet_counts[{field_name, counts[{value, count}]}]}; an error is {message}. Only the collection "products" exists;
// its schema requires a string "title". filter_by understands `field:=value` / `field:value` joined by &&, and
// `id:[a,b]` (values in backticks too).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-typesense-admin-key";
export const COLLECTION = "products";

const refuse = (status: number, message: string) => Response.json({ message }, { status });
type Doc = Record<string, any>;

function filterFor(filter: string): ((d: Doc) => boolean) | null {
  const tests: ((d: Doc) => boolean)[] = [];
  for (const part of filter.split("&&").map((p) => p.trim())) {
    const list = /^([A-Za-z0-9_.]+):\[(.*)\]$/.exec(part);
    if (list) {
      const values = list[2]!.split(",").map((v) => v.trim().replace(/^`(.*)`$/, "$1"));
      tests.push((d) => values.includes(String(d[list[1]!])));
      continue;
    }
    const one = /^([A-Za-z0-9_.]+):=?(.+)$/.exec(part);
    if (!one) return null;
    const want = one[2]!.trim().replace(/^`(.*)`$/, "$1");
    tests.push((d) => String(d[one[1]!]) === want);
  }
  return (d) => tests.every((t) => t(d));
}

export function startFakeTypesense() {
  const docs = new Map<string, Doc>();
  let autoId = 1000;
  const fake = startFakeHttp((req) => {
    if (req.headers.get("x-typesense-api-key") !== FAKE_KEY)
      return refuse(401, "Forbidden - a valid `x-typesense-api-key` header must be sent.");
    const m = /^\/collections\/([^/]+)\/documents(?:\/(import|search))?$/.exec(req.path);
    if (!m) return refuse(404, "Not Found");
    const name = decodeURIComponent(m[1]!);
    if (name !== COLLECTION) return refuse(404, `Could not find a collection named \`${name}\`.`);

    if (m[2] === "import" && req.method === "POST") {
      const action = req.query.get("action") ?? "create";
      const raw = typeof req.body === "string" ? req.body : req.body === null ? "" : JSON.stringify(req.body); // one line parses as JSON
      const lines = raw.split("\n").filter((l) => l.trim());
      const out = lines.map((line) => {
        let d: Doc;
        try {
          d = JSON.parse(line);
        } catch {
          return { success: false, error: "Bad JSON.", document: line };
        }
        if (typeof d.title !== "string")
          return { success: false, error: "Field `title` has been declared in the schema, but is not found in the document.", document: line };
        if (d.id !== undefined && typeof d.id !== "string") return { success: false, error: "Document's `id` field should be a string.", document: line };
        const id = d.id ?? String(autoId++);
        if (action === "create" && docs.has(id)) return { success: false, error: "A document with id " + id + " already exists.", document: line };
        docs.set(id, action === "update" || action === "emplace" ? { ...docs.get(id), ...d, id } : { ...d, id });
        return { success: true };
      });
      return new Response(out.map((o) => JSON.stringify(o)).join("\n"), { headers: { "content-type": "text/plain" } });
    }

    if (m[2] === "search" && req.method === "GET") {
      const q = req.query.get("q");
      if (q === null) return refuse(400, "Parameter `q` is required.");
      const queryBy = req.query.get("query_by");
      if (!queryBy) return refuse(400, "Parameter `query_by` is required.");
      const fields = queryBy.split(",").map((f) => f.trim());
      let hits = [...docs.values()].filter((d) => q === "*" || fields.some((f) => String(d[f] ?? "").toLowerCase().includes(q.toLowerCase())));
      const filterBy = req.query.get("filter_by");
      if (filterBy) {
        const f = filterFor(filterBy);
        if (!f) return refuse(400, "Could not parse the filter query.");
        hits = hits.filter(f);
      }
      const perPage = Number(req.query.get("per_page") ?? 10);
      const page = Number(req.query.get("page") ?? 1);
      const facetBy = req.query.get("facet_by");
      const facet_counts = facetBy
        ? facetBy.split(",").map((field_name) => {
            const counts: Record<string, number> = {};
            for (const h of hits) if (h[field_name] !== undefined) counts[String(h[field_name])] = (counts[String(h[field_name])] ?? 0) + 1;
            return { field_name, counts: Object.entries(counts).map(([value, count]) => ({ value, count, highlighted: value })), stats: {} };
          })
        : [];
      return Response.json({
        facet_counts,
        found: hits.length,
        out_of: docs.size,
        page,
        request_params: { collection_name: name, per_page: perPage, q },
        search_time_ms: 0,
        hits: hits.slice((page - 1) * perPage, page * perPage).map((document) => ({ document, highlights: [], text_match: 100 })),
      });
    }

    if (!m[2] && req.method === "DELETE") {
      const filterBy = req.query.get("filter_by");
      const f = filterBy ? filterFor(filterBy) : null;
      if (!f) return refuse(400, "Could not parse the filter query.");
      let num_deleted = 0;
      for (const [id, d] of docs) if (f(d)) num_deleted += Number(docs.delete(id));
      return Response.json({ num_deleted });
    }
    return refuse(404, "Not Found");
  });
  return { ...fake, docs };
}

if (import.meta.main) {
  const fake = startFakeTypesense();
  console.log(`fake Typesense on ${fake.url}  (apiKey: ${FAKE_KEY}, collection: ${COLLECTION})`);
}
