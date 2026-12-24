// A fake Neo4j on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the neo4j connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ code: "Neo.X", message }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/db/neo4j/query/v2", (req) => Response.json(String(req.body?.statement).startsWith("UNWIND") ? { data: { fields: ["total"], values: [[1]] }, counters: { nodesCreated: 1, relationshipsCreated: 1, propertiesSet: 2 } } : { data: { fields: ["name", "p"], values: [["Ana", { elementId: "4:x:0", labels: ["Person"], properties: { name: "Ana" } }]] }, counters: { nodesCreated: 1, nodesDeleted: 0, relationshipsCreated: 0, relationshipsDeleted: 0, propertiesSet: 1 } }, { status: 202 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1uZW80ai11c2VybmFtZTpmYWtlLW5lbzRqLXBhc3N3b3Jk";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Neo4j on ${startFake().url}`);
