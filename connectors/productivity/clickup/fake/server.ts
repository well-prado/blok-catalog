// A fake ClickUp on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the clickup connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const TASK = { id: "86abc", name: "Call Ada", status: { status: "to do" }, url: "https://app.clickup.com/t/86abc", due_date: "1767225600000", assignees: [{ id: 7 }] };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ err: message, ECODE: `FAKE_${status}` });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/list/901/task", () => Response.json(TASK)],
  ["PUT", "/task/86abc", () => Response.json(TASK)],
  ["GET", "/list/901/task", () => Response.json({ tasks: [TASK], last_page: true })],
  ["POST", "/task/86abc/comment", () => Response.json({ id: 458, hist_id: "26508", date: 1767225600000 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-clickup-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake ClickUp on ${startFake().url}`);
