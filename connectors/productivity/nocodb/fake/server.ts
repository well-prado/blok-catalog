// A fake NocoDB on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the nocodb connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: "FAKE", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api/v3/data/b1/t1/records", () => Response.json({ records: [{ id: 1, fields: { Name: "Ada" } }], next: null })],
  ["POST", "/api/v3/data/b1/t1/records", () => Response.json({ records: [{ id: 1, fields: { Name: "Ada" } }] })],
  ["PATCH", "/api/v3/data/b1/t1/records", () => Response.json({ records: [{ id: 1, fields: { Name: "Ada" } }] })],
  ["POST", "/api/v3/data/b1/t1/records/upsert", () => Response.json({ records: [{ id: 1, fields: { Name: "Ada" } }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("xc-token") === "fake-nocodb-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake NocoDB on ${startFake().url}`);
