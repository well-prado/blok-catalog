// A fake Asana on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/work.ts   (prints its URL; bind it as the asana connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ message, phrase: `status ${status}` }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/tasks/1", () => Response.json({ data: { gid: "1", name: "Ship", notes: "", completed: false, due_on: null, assignee: { name: "Ada" }, projects: [{ name: "Web" }], permalink_url: "https://asana/1", modified_at: "2026-12-01T00:00:00Z", custom_fields: [{ gid: "f1", name: "Stage", display_value: "Beta" }] } })],
  ["POST", "/tasks/1/subtasks", () => Response.json({ data: { gid: "2", permalink_url: "https://asana/2" } })],
  ["DELETE", "/tasks/1", () => Response.json({ data: {} })],
  ["GET", "/workspaces/w1/tasks/search", () => Response.json({ data: [{ gid: "1", name: "Ship", notes: "", completed: false, due_on: null, assignee: { name: "Ada" }, projects: [{ name: "Web" }], permalink_url: "https://asana/1", modified_at: "2026-12-01T00:00:00Z", custom_fields: [{ gid: "f1", name: "Stage", display_value: "Beta" }] }] })],
  ["POST", "/sections/s1/addTask", () => Response.json({ data: {} })],
  ["GET", "/projects", () => Response.json({ data: [{ gid: "p1", name: "Web" }], next_page: null })],
  ["GET", "/projects/p1/sections", () => Response.json({ data: [{ gid: "s1", name: "Doing" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-asana-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Asana on ${startFake().url}`);
