// A fake Asana on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the asana connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const TASK = { gid: "120", name: "Call Ada", completed: false, due_on: "2027-01-10", permalink_url: "https://app.asana.com/0/0/120" };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ message, phrase: `status ${status}` }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/tasks", () => Response.json({ data: TASK }, { status: 201 })],
  ["PUT", "/tasks/120", () => Response.json({ data: { ...TASK, completed: true } })],
  ["GET", "/tasks", () => Response.json({ data: [TASK], next_page: { offset: "next1" } })],
  ["POST", "/tasks/120/stories", () => Response.json({ data: { gid: "s1", type: "comment" } })],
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
