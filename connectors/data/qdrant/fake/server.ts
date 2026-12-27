// A fake Qdrant REST API (upsert points, query points) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the qdrant connection's apiBase and apiKey)
// Answers follow Qdrant's documented shape: {result, status: "ok", time} or {status: {error}, result: null, time}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-qdrant-key";
export const COLLECTION = "docs"; // the one collection the fake has: 3-dimensional cosine vectors
export const DIM = 3;

type Point = { id: string | number; vector: number[]; payload: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ok = (result: unknown) => Response.json({ result, status: "ok", time: 0.001 });
const refuse = (status: number, error: string) => Response.json({ status: { error }, result: null, time: 0.001 }, { status });

const cosine = (a: number[], b: number[]) => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! ** 2;
    nb += b[i]! ** 2;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
};

// The subset of Qdrant's filter the connector sends: must[] of {key, match: {value} | {any}} or {key, range}.
function passes(filter: any, payload: Record<string, unknown>): boolean {
  return (filter?.must ?? []).every((c: any) => {
    const v = c.key.split(".").reduce((o: any, k: string) => o?.[k], payload); // `a.b` is the field b inside a
    const vals = Array.isArray(v) ? v : [v];
    if (c.match && "value" in c.match) return vals.includes(c.match.value);
    if (c.match && "any" in c.match) return vals.some((x) => c.match.any.includes(x));
    if (c.range) return vals.some((x) => typeof x === "number" && x >= c.range.gte && x <= c.range.lte);
    return false;
  });
}

export function startFakeQdrant() {
  const points = new Map<string, Point>(); // by String(id): Qdrant overwrites a point with the same id
  const fake = startFakeHttp((req) => {
    if (req.headers.get("api-key") !== FAKE_KEY) return new Response("Must provide an API key or an Authorization bearer token", { status: 401 });
    const m = /^\/collections\/([^/]+)\/points(\/query)?$/.exec(req.path);
    if (!m) return refuse(404, "Not found");
    const name = decodeURIComponent(m[1]!);
    if (name !== COLLECTION) return refuse(404, `Not found: Collection \`${name}\` doesn't exist!`);
    if (req.method === "PUT" && !m[2]) {
      const list = req.body?.points;
      if (!Array.isArray(list)) return refuse(400, "Format error in JSON body: missing field `points`");
      for (const p of list) {
        if (!(typeof p.id === "number" || (typeof p.id === "string" && UUID.test(p.id))))
          return refuse(400, `Format error in JSON body: value ${p.id} is not a valid point ID, valid values are either an unsigned integer or a UUID`);
        if (!Array.isArray(p.vector) || p.vector.length !== DIM)
          return refuse(400, `Wrong input: Vector dimension error: expected dim: ${DIM}, got ${p.vector?.length ?? 0}`);
      }
      for (const p of list) points.set(String(p.id).toLowerCase(), { id: p.id, vector: p.vector, payload: p.payload ?? {} });
      return ok({ operation_id: points.size, status: req.query.get("wait") === "true" ? "completed" : "acknowledged" });
    }
    if (req.method === "POST" && m[2]) {
      const q = req.body?.query;
      if (!Array.isArray(q) || q.length !== DIM) return refuse(400, `Wrong input: Vector dimension error: expected dim: ${DIM}, got ${q?.length ?? 0}`);
      const hits = [...points.values()]
        .filter((p) => passes(req.body.filter, p.payload))
        .map((p) => ({ id: p.id, version: 1, score: cosine(q, p.vector), ...(req.body.with_payload ? { payload: p.payload } : {}) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, req.body.limit ?? 10);
      return ok({ points: hits });
    }
    return refuse(404, "Not found");
  });
  return { ...fake, points };
}

if (import.meta.main) {
  const fake = startFakeQdrant();
  console.log(`fake Qdrant on ${fake.url}  (api-key: ${FAKE_KEY}, collection: ${COLLECTION})`);
}
