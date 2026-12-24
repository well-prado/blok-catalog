// A fake Clockify on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the clockify connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const ENTRY = { id: "e1", description: "Call", projectId: "p1", userId: "u1", billable: true, timeInterval: { start: "2026-12-24T10:00:00Z", end: "2026-12-24T11:00:00Z", duration: "PT1H" } };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, code: 501 });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/workspaces/*/time-entries", () => Response.json(ENTRY, { status: 201 })],
  ["GET", "/v1/workspaces/*/user/*/time-entries", () => Response.json([ENTRY])],
  ["GET", "/v1/workspaces/*/projects", () => Response.json([{ id: "p1", name: "Site", clientId: "", billable: true, archived: false }])],
  ["POST", "/v1/workspaces/*/projects", () => Response.json({ id: "p1", name: "Site" }, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-clockify-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Clockify on ${startFake().url}`);
