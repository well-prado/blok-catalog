// A fake GitLab on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the gitlab connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v4/projects/*/issues", () => Response.json({ id: 84, iid: 14, web_url: "https://gitlab.com/acme/app/-/issues/14" })],
  ["POST", "/api/v4/projects/42/issues/14/notes", () => Response.json({ id: 302, body: "Fixed" })],
  ["POST", "/api/v4/projects/42/pipeline", () => Response.json({ id: 61, status: "created", web_url: "https://gitlab.com/acme/app/-/pipelines/61" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("private-token") === "fake-gitlab-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake GitLab on ${startFake().url}`);
