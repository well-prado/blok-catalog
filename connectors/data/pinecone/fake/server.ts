// A fake Pinecone index data plane (POST /vectors/upsert, POST /query) on the shared fake-http kit, for this
// connector's tests. Run alone: bun fake/server.ts   (prints its URL and key: bind them as the pinecone connection's
// indexHost and apiKey). Errors follow Pinecone's documented rpcStatus shape: {code, message, details}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-pinecone-key";
export const DIM = 3; // the index's dimension; cosine metric
export const API_VERSION = "2025-10";

type Vec = { id: string; values: number[]; metadata?: Record<string, unknown> };

const refuse = (status: number, code: number, message: string) => Response.json({ code, message, details: [] }, { status });

const cosine = (a: number[], b: number[]) => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! ** 2;
    nb += b[i]! ** 2;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
};

// The subset of Pinecone's metadata filter the connector sends: {field: {$eq: v} | {$in: [..]}}, all fields ANDed. A
// list field matches when it holds the value.
function passes(filter: any, md: Record<string, unknown> = {}): boolean {
  return Object.entries(filter ?? {}).every(([k, op]: [string, any]) => {
    const vals = Array.isArray(md[k]) ? (md[k] as unknown[]) : [md[k]];
    if ("$eq" in op) return vals.includes(op.$eq);
    if ("$in" in op) return vals.some((v) => op.$in.includes(v));
    return false;
  });
}

export function startFakePinecone() {
  const namespaces = new Map<string, Map<string, Vec>>(); // "" is the default namespace
  const ns = (name: unknown) => {
    const key = typeof name === "string" ? name : "";
    if (!namespaces.has(key)) namespaces.set(key, new Map());
    return namespaces.get(key)!;
  };
  const fake = startFakeHttp((req) => {
    if (req.headers.get("api-key") !== FAKE_KEY) return refuse(401, 16, "Invalid API Key");
    if (req.method !== "POST") return refuse(404, 5, "Not Found");
    if (req.path === "/vectors/upsert") {
      const list = req.body?.vectors;
      if (!Array.isArray(list) || !list.length) return refuse(400, 3, "Invalid request: vectors must not be empty");
      for (const v of list)
        if (!Array.isArray(v.values) || v.values.length !== DIM)
          return refuse(400, 3, `Vector dimension ${v.values?.length ?? 0} does not match the dimension of the index ${DIM}`);
      const space = ns(req.body.namespace);
      for (const v of list) space.set(v.id, { id: v.id, values: v.values, metadata: v.metadata });
      return Response.json({ upsertedCount: list.length });
    }
    if (req.path === "/query") {
      const q = req.body?.vector;
      if (!Array.isArray(q) || q.length !== DIM)
        return refuse(400, 3, `Vector dimension ${q?.length ?? 0} does not match the dimension of the index ${DIM}`);
      const matches = [...ns(req.body.namespace).values()]
        .filter((v) => passes(req.body.filter, v.metadata))
        .map((v) => ({ id: v.id, score: cosine(q, v.values), values: [], ...(req.body.includeMetadata && v.metadata ? { metadata: v.metadata } : {}) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, req.body.topK ?? 10);
      return Response.json({ results: [], matches, namespace: req.body.namespace ?? "", usage: { readUnits: 1 } });
    }
    return refuse(404, 5, "Not Found");
  });
  return { ...fake, namespaces, ns };
}

if (import.meta.main) {
  const fake = startFakePinecone();
  console.log(`fake Pinecone index on ${fake.url}  (Api-Key: ${FAKE_KEY}, dimension ${DIM})`);
}
