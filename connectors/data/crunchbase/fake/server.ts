// A fake Crunchbase on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the crunchbase connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ([{ status, code: "X", message }]);

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/searches/organizations", () => Response.json({ count: 12, entities: [{ uuid: "u1", properties: { identifier: { value: "Loja", permalink: "loja" } } }] })],
  ["GET", "/entities/organizations/loja", () => Response.json({ properties: { identifier: { uuid: "u1", value: "Loja" }, founded_on: { value: "2015-01-01", precision: "year" } }, cards: { founders: [{ identifier: { uuid: "p1", value: "Ana" } }] } })],
  ["GET", "/autocompletes", () => Response.json({ entities: [{ identifier: { uuid: "u1", value: "Loja", permalink: "loja", entity_def_id: "organization" }, short_description: "Sells." }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-cb-user-key") === "fake-crunchbase-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Crunchbase on ${startFake().url}`);
