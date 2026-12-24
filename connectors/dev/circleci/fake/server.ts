// A fake CircleCI on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the circleci connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/project/gh/acme/api/pipeline", () => Response.json({ id: "p1", number: 25, state: "pending", created_at: "2026-01-01T00:00:00Z" }, { status: 201 })],
  ["GET", "/pipeline/p1/workflow", () => Response.json({ items: [{ id: "w1", name: "test", status: "success", pipeline_id: "p1", pipeline_number: 25, project_slug: "gh/acme/api", created_at: "2026-01-01T00:00:00Z", stopped_at: "2026-01-01T00:00:00Z" }], next_page_token: null })],
  ["POST", "/workflow/w1/rerun", () => Response.json({ workflow_id: "w2" }, { status: 202 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("circle-token") === "fake-circleci-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake CircleCI on ${startFake().url}`);
