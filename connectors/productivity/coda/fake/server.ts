// A fake Coda on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the coda connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ statusCode: status, statusMessage: "Refused", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/docs/d1/tables/Tasks/rows", () => Response.json({ items: [{ id: "i-1", type: "row", name: "Write", values: { Name: "Write", Status: "Open" }, updatedAt: "2026-01-01T00:00:00Z", browserLink: "https://coda.io/d/_d1#r1" }], nextPageToken: "n2" })],
  ["POST", "/docs/d1/tables/Tasks/rows", () => Response.json({ requestId: "q1" }, { status: 202 })],
  ["DELETE", "/docs/d1/tables/Tasks/rows/i-1", () => Response.json({ requestId: "q2", id: "i-1" }, { status: 202 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-coda-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Coda on ${startFake().url}`);
