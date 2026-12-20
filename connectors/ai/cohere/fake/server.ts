// A fake Cohere API v2 rerank (POST /v2/rerank) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the cohere connection's apiBase and apiKey)
// Answers follow Cohere's documented shape: {id, results: [{index, relevance_score}], meta} or {id, message}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-cohere-key";
export const MODEL = "rerank-v3.5"; // the only model the fake knows

const refuse = (status: number, message: string) => Response.json({ id: "err_1", message }, { status });
const words = (s: string) => new Set(s.toLowerCase().match(/\w+/g) ?? []);

// A stand-in relevance: the share of the query's words a document holds (the real model is not this, only its shape).
export function relevance(query: string, doc: string) {
  const q = words(query);
  const d = words(doc);
  let hit = 0;
  for (const w of q) if (d.has(w)) hit++;
  return q.size ? hit / q.size : 0;
}

export function startFakeCohere() {
  return startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_KEY}`) return refuse(401, "invalid api token");
    if (req.method !== "POST" || req.path !== "/v2/rerank") return refuse(404, "not found");
    const { model, query, documents, top_n } = req.body ?? {};
    if (model !== MODEL) return refuse(404, `model '${model}' not found, make sure the correct model ID was used and that you have access to the model.`);
    if (typeof query !== "string" || !query) return refuse(400, "invalid request: query must be a non-empty string");
    if (!Array.isArray(documents) || !documents.length) return refuse(400, "invalid request: list of documents must not be empty");
    const results = documents
      .map((d: string, index: number) => ({ index, relevance_score: relevance(query, d) }))
      .sort((a, b) => b.relevance_score - a.relevance_score || a.index - b.index)
      .slice(0, top_n ?? documents.length);
    return Response.json({ id: "rr_1", results, meta: { api_version: { version: "2" }, billed_units: { search_units: 1 } } });
  });
}

if (import.meta.main) {
  const fake = startFakeCohere();
  console.log(`fake Cohere on ${fake.url}  (key: ${FAKE_KEY}, model: ${MODEL})`);
}
