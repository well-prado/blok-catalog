// A fake Weaviate on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the weaviate connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: [{ message }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/batch/objects", (req) => Response.json(req.body.objects.map((x: any) => ({ ...x, result: { status: "SUCCESS" } })))],
  ["POST", "/v1/graphql", () => Response.json({ data: { Get: { Documents: [{ blokId: "doc-1", lang: "pt", _additional: { id: "11111111-1111-4111-8111-111111111111", distance: 0.25 } }] } } })],
  ["DELETE", "/v1/objects/Documents/11111111-1111-4111-8111-111111111111", () => new Response(null, { status: 204 })],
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

if (import.meta.main) console.log(`fake Weaviate on ${startFake().url}`);
