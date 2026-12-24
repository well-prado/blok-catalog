// A fake Strapi on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the strapi connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ data: null, error: { status, name: "FakeError", message, details: {} } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api/articles", () => Response.json({ data: [{ id: 1, documentId: "d1", title: "blok" }], meta: { pagination: { page: 1, pageSize: 25, pageCount: 1, total: 1 } } })],
  ["POST", "/api/articles", () => Response.json({ data: { id: 1, documentId: "d1", title: "blok" }, meta: {} }, { status: 201 })],
  ["PUT", "/api/articles/d1", () => Response.json({ data: { id: 1, documentId: "d1", title: "new" }, meta: {} })],
  ["DELETE", "/api/articles/d1", () => new Response(null, { status: 204 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-strapi-apitoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Strapi on ${startFake().url}`);
