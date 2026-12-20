// A fake Algolia Search API (batch, query) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL, app id and key: bind them as the algolia connection's apiBase, appId
// and apiKey). Answers follow Algolia's documented shapes: a batch answers {taskID, objectIDs}; a query {hits (each with
// objectID and _highlightResult), nbHits, page, nbPages, hitsPerPage, facets {name: {value: count}}, ...}; an error is
// {message, status}. The fake applies each task at once. filters understand `field:value` joined by AND.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_APP_ID = "FAKEAPP123";
export const FAKE_KEY = "fake-algolia-admin-key";

const refuse = (status: number, message: string) => Response.json({ message, status }, { status });
type Doc = Record<string, any>;

function filterFor(filters: string): ((d: Doc) => boolean) | null {
  const tests: ((d: Doc) => boolean)[] = [];
  for (const part of filters.split(/\s+AND\s+/)) {
    const m = /^\s*([A-Za-z0-9_.]+):(?:"([^"]*)"|'([^']*)'|(\S+))\s*$/.exec(part);
    if (!m) return null;
    const want = m[2] ?? m[3] ?? m[4];
    tests.push((d) => String(d[m[1]!]) === want);
  }
  return (d) => tests.every((t) => t(d));
}

export function startFakeAlgolia() {
  const indexes = new Map<string, Map<string, Doc>>();
  let nextTask = 100;
  const fake = startFakeHttp((req) => {
    if (req.headers.get("x-algolia-application-id") !== FAKE_APP_ID || req.headers.get("x-algolia-api-key") !== FAKE_KEY)
      return refuse(403, "Invalid Application-ID or API key");
    const m = /^\/1\/indexes\/([^/]+)\/(batch|query)$/.exec(req.path);
    if (!m || req.method !== "POST") return refuse(404, "Not Found");
    const name = decodeURIComponent(m[1]!);

    if (m[2] === "batch") {
      const requests = req.body?.requests;
      if (!Array.isArray(requests)) return refuse(400, "Missing requests attribute");
      let idx = indexes.get(name);
      if (!idx) indexes.set(name, (idx = new Map()));
      const objectIDs: string[] = [];
      for (const r of requests) {
        const id = r?.body?.objectID;
        if (typeof id !== "string" || !id) return refuse(400, "objectID must be a non-empty string");
        if (r.action === "updateObject" || r.action === "addObject") idx.set(id, r.body);
        else if (r.action === "deleteObject") idx.delete(id);
        else return refuse(400, `invalid action: ${r.action}`);
        objectIDs.push(id);
      }
      return Response.json({ taskID: nextTask++, objectIDs });
    }

    const idx = indexes.get(name);
    if (!idx) return refuse(404, "Index does not exist");
    const { query = "", filters, hitsPerPage = 20, page = 0, facets } = req.body ?? {};
    let hits = [...idx.values()].filter(
      (d) => !query || Object.values(d).some((v) => typeof v === "string" && v.toLowerCase().includes(String(query).toLowerCase())),
    );
    if (filters) {
      const f = filterFor(filters);
      if (!f) return refuse(400, `filters: Unexpected token at col 7`);
      hits = hits.filter(f);
    }
    const facetCounts = Array.isArray(facets)
      ? Object.fromEntries(
          facets.map((f: string) => {
            const counts: Record<string, number> = {};
            for (const h of hits) if (h[f] !== undefined) counts[String(h[f])] = (counts[String(h[f])] ?? 0) + 1;
            return [f, counts];
          }),
        )
      : undefined;
    return Response.json({
      hits: hits.slice(page * hitsPerPage, (page + 1) * hitsPerPage).map((h) => ({ ...h, _highlightResult: {}, _rankingInfo: {} })),
      nbHits: hits.length,
      page,
      nbPages: Math.ceil(hits.length / hitsPerPage),
      hitsPerPage,
      exhaustiveNbHits: true,
      query,
      params: "",
      processingTimeMS: 1,
      ...(facetCounts ? { facets: facetCounts } : {}),
    });
  });
  return { ...fake, indexes };
}

if (import.meta.main) {
  const fake = startFakeAlgolia();
  console.log(`fake Algolia on ${fake.url}  (appId: ${FAKE_APP_ID}, apiKey: ${FAKE_KEY})`);
}
