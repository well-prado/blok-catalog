// A fake Meilisearch (documents, search, delete-batch) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the meilisearch connection's apiBase and apiKey)
// Answers follow Meilisearch's documented shapes: a write answers 202 with a summarized task
// {taskUid, indexUid, status: "enqueued", type, enqueuedAt}; an error is {message, code, type, link}. The fake applies a
// task at once. Its filter understands `field = value` (and `AND` of those); facets count the hits' values.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-meili-master-key";
export const ENQUEUED_AT = "2026-01-01T00:00:00.000000Z";

const refuse = (status: number, code: string, type: string, message: string) =>
  Response.json({ message, code, type, link: `https://docs.meilisearch.com/errors#${code}` }, { status });

type Doc = Record<string, any>;

function matchesFilter(doc: Doc, filter: string): boolean | null {
  const parts = filter.split(/\s+AND\s+/);
  let ok = true;
  for (const p of parts) {
    const m = /^\s*([A-Za-z0-9_.]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))\s*$/.exec(p);
    if (!m) return null;
    const want = m[2] ?? m[3] ?? m[4];
    if (String(doc[m[1]!]) !== want) ok = false;
  }
  return ok;
}

export function startFakeMeilisearch() {
  const indexes = new Map<string, { primaryKey: string; docs: Map<string, Doc> }>();
  let nextTask = 1;
  const task = (indexUid: string, type: string) =>
    Response.json({ taskUid: nextTask++, indexUid, status: "enqueued", type, enqueuedAt: ENQUEUED_AT }, { status: 202 });

  const fake = startFakeHttp((req) => {
    const auth = req.headers.get("authorization");
    if (!auth) return refuse(401, "missing_authorization_header", "auth", "The Authorization header is missing. It must use the bearer authorization method.");
    if (auth !== `Bearer ${FAKE_KEY}`) return refuse(403, "invalid_api_key", "auth", "The provided API key is invalid.");
    const m = /^\/indexes\/([^/]+)\/(documents|search|documents\/delete-batch)$/.exec(req.path);
    if (!m) return refuse(404, "not_found", "invalid_request", "Not Found");
    const uid = decodeURIComponent(m[1]!);
    const what = m[2];
    if (what === "documents" && (req.method === "POST" || req.method === "PUT")) {
      if (!Array.isArray(req.body)) return refuse(400, "malformed_payload", "invalid_request", "The json payload provided is malformed.");
      let idx = indexes.get(uid);
      if (!idx) indexes.set(uid, (idx = { primaryKey: req.query.get("primaryKey") ?? "id", docs: new Map() }));
      for (const d of req.body) {
        const id = d?.[idx.primaryKey];
        if (id !== undefined) idx.docs.set(String(id), req.method === "PUT" ? { ...idx.docs.get(String(id)), ...d } : d);
      }
      return task(uid, "documentAdditionOrUpdate");
    }
    if (what === "documents/delete-batch" && req.method === "POST") {
      if (!Array.isArray(req.body)) return refuse(400, "malformed_payload", "invalid_request", "The json payload provided is malformed.");
      for (const id of req.body) indexes.get(uid)?.docs.delete(String(id));
      return task(uid, "documentDeletion");
    }
    if (what === "search" && req.method === "POST") {
      const idx = indexes.get(uid);
      if (!idx) return refuse(404, "index_not_found", "invalid_request", `Index \`${uid}\` not found.`);
      const { q = "", filter, limit = 20, offset = 0, facets } = req.body ?? {};
      let hits = [...idx.docs.values()].filter((d) =>
        !q || Object.values(d).some((v) => typeof v === "string" && v.toLowerCase().includes(String(q).toLowerCase())),
      );
      if (filter) {
        const results = hits.map((d) => matchesFilter(d, filter));
        if (results.includes(null))
          return refuse(400, "invalid_search_filter", "invalid_request", `Was expecting an operation \`=\` at \`${filter}\`.`);
        hits = hits.filter((_, i) => results[i]);
      }
      const facetDistribution = Array.isArray(facets)
        ? Object.fromEntries(
            facets.map((f: string) => {
              const counts: Record<string, number> = {};
              for (const h of hits) if (h[f] !== undefined) counts[String(h[f])] = (counts[String(h[f])] ?? 0) + 1;
              return [f, counts];
            }),
          )
        : undefined;
      return Response.json({
        hits: hits.slice(offset, offset + limit),
        query: q,
        processingTimeMs: 1,
        limit,
        offset,
        estimatedTotalHits: hits.length,
        ...(facetDistribution ? { facetDistribution, facetStats: {} } : {}),
      });
    }
    return refuse(405, "method_not_allowed", "invalid_request", "Method Not Allowed");
  });
  return { ...fake, indexes };
}

if (import.meta.main) {
  const fake = startFakeMeilisearch();
  console.log(`fake Meilisearch on ${fake.url}  (apiKey: ${FAKE_KEY})`);
}
