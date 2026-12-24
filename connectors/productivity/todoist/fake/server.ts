// A fake Todoist on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the todoist connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const TASK = { id: "6X", content: "Buy milk", description: "", project_id: "p1", labels: ["home"], priority: 1, due: { date: "2027-01-10", is_recurring: false, string: "10 Jan" } };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message, error_code: status, http_code: status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v1/tasks", () => Response.json(TASK)],
  ["POST", "/api/v1/tasks/6X/close", () => new Response(null, { status: 204 })],
  ["GET", "/api/v1/tasks", () => Response.json({ results: [TASK], next_cursor: null })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-todoist-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Todoist on ${startFake().url}`);
