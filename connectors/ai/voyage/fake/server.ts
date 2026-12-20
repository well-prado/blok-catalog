// A fake Voyage AI API (POST /v1/embeddings, POST /v1/rerank) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the voyage connection's apiBase and apiKey)
// Answers follow Voyage's documented shape: {object: "list", data, model, usage: {total_tokens}} or {detail}.
import { createHash } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-voyage-key";
export const EMBED_MODEL = "voyage-3.5";
export const RERANK_MODEL = "rerank-2.5";
export const DEFAULT_DIM = 4; // the fake's default; the real voyage-3.5 answers 1024

const refuse = (status: number, detail: string) => Response.json({ detail }, { status });
const words = (s: string) => s.toLowerCase().match(/\w+/g) ?? [];

// A stand-in embedding: the same text (and input_type) gives the same vector, each number in [-1, 1).
export function fakeVector(text: string, dim: number, inputType: string | null = null) {
  const h = createHash("sha256").update(`${inputType ?? ""}:${text}`).digest();
  return Array.from({ length: dim }, (_, i) => h[i % h.length]! / 128 - 1);
}

export function relevance(query: string, doc: string) {
  const q = new Set(words(query));
  const d = new Set(words(doc));
  let hit = 0;
  for (const w of q) if (d.has(w)) hit++;
  return q.size ? hit / q.size : 0;
}

export function startFakeVoyage() {
  return startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_KEY}`) return refuse(401, "Provided API key is invalid.");
    if (req.method !== "POST") return refuse(404, "Not Found");
    const b = req.body ?? {};
    if (req.path === "/v1/embeddings") {
      if (b.model !== EMBED_MODEL) return refuse(400, `Model ${b.model} is not supported.`);
      const list = typeof b.input === "string" ? [b.input] : b.input;
      if (!Array.isArray(list) || !list.length) return refuse(400, "Input cannot be empty.");
      if (b.input_type != null && !["query", "document"].includes(b.input_type)) return refuse(400, "input_type must be query, document or null.");
      const dim = b.output_dimension ?? DEFAULT_DIM;
      return Response.json({
        object: "list",
        data: list.map((t: string, index: number) => ({ object: "embedding", embedding: fakeVector(t, dim, b.input_type ?? null), index })),
        model: b.model,
        usage: { total_tokens: list.reduce((n: number, t: string) => n + words(t).length, 0) },
      });
    }
    if (req.path === "/v1/rerank") {
      if (b.model !== RERANK_MODEL) return refuse(400, `Model ${b.model} is not supported.`);
      if (typeof b.query !== "string" || !Array.isArray(b.documents) || !b.documents.length) return refuse(400, "query and documents are required.");
      const data = b.documents
        .map((d: string, index: number) => ({ relevance_score: relevance(b.query, d), index }))
        .sort((x: any, y: any) => y.relevance_score - x.relevance_score || x.index - y.index)
        .slice(0, b.top_k ?? b.documents.length);
      const tokens = words(b.query).length * b.documents.length + b.documents.reduce((n: number, d: string) => n + words(d).length, 0);
      return Response.json({ object: "list", data, model: b.model, usage: { total_tokens: tokens } });
    }
    return refuse(404, "Not Found");
  });
}

if (import.meta.main) {
  const fake = startFakeVoyage();
  console.log(`fake Voyage AI on ${fake.url}  (key: ${FAKE_KEY}, models: ${EMBED_MODEL}, ${RERANK_MODEL})`);
}
