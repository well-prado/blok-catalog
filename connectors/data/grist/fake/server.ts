// A fake Grist on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the grist connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api/docs/d1/tables/Pets/records", () => Response.json({ records: [{ id: 1, fields: { pet: "cat", age: 3 } }] })],
  ["PUT", "/api/docs/d1/tables/Pets/records", () => Response.json(null)],
  ["POST", "/api/docs/d1/tables/Pets/records", () => Response.json({ records: [{ id: 5 }] })],
  ["POST", "/api/docs/d1/sql", () => Response.json({ statement: "select ...", records: [{ fields: { name: "Tom" } }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-grist-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Grist on ${startFake().url}`);
