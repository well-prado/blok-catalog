// A fake Elasticsearch on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the elasticsearch connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { root_cause: [{ type: "fake", reason: message }], type: "fake", reason: message }, status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/articles/_search", () => Response.json({ took: 1, hits: { total: { value: 3, relation: "eq" }, hits: [{ _index: "articles", _id: "1", _score: null, _source: { title: "Hello" }, sort: [1] }] } })],
  ["POST", "/*/_bulk", (req) => {
    const lines = String(typeof req.body === "string" ? req.body : JSON.stringify(req.body)).trim().split("\n").map((l) => JSON.parse(l));
    return Response.json({ errors: false, items: lines.filter((l) => l.index || l.delete).map((l) => (l.index ? { index: { ...l.index, status: 201 } } : { delete: { ...l.delete, status: 200 } })) });
  }],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => true;

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Elasticsearch on ${startFake().url}`);
