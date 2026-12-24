// A fake Harvest on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the harvest connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/time_entries", () => Response.json({ id: 636718192, spent_date: "2026-01-05", hours: 1.5, notes: "Docs", is_running: false, user: { id: 1, name: "Ada" }, project: { id: 2, name: "Site" }, task: { id: 3, name: "Writing" } }, { status: 201 })],
  ["GET", "/time_entries", () => Response.json({ time_entries: [{ id: 636718192, spent_date: "2026-01-05", hours: 1.5, notes: "Docs", is_running: false, user: { id: 1, name: "Ada" }, project: { id: 2, name: "Site" }, task: { id: 3, name: "Writing" } }], per_page: 100, total_pages: 1, total_entries: 1, next_page: null, page: 1 })],
  ["GET", "/projects", () => Response.json({ projects: [{ id: 2, name: "Site", code: null, is_active: true, client: { id: 1, name: "Acme" } }], next_page: null })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-harvest-accesstoken" && req.headers.get("harvest-account-id") === "fake-harvest-accountid";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Harvest on ${startFake().url}`);
