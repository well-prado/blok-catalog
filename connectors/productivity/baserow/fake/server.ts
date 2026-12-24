// A fake Baserow on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the baserow connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: "ERROR_FAKE", detail: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api/database/rows/table/7/", () => Response.json({ count: 1, next: null, previous: null, results: [{ id: 1, order: "1.00", Name: "Ada" }] })],
  ["POST", "/api/database/rows/table/7/", () => Response.json({ id: 1, order: "1.00", Name: "Ada" })],
  ["PATCH", "/api/database/rows/table/7/1/", () => Response.json({ id: 1, order: "1.00", Name: "Ada" })],
  ["DELETE", "/api/database/rows/table/7/1/", () => new Response(null, { status: 204 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Token fake-baserow-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Baserow on ${startFake().url}`);
