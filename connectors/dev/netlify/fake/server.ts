// A fake Netlify on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the netlify connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: status, message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/sites/s1/builds", () => Response.json({ id: "b1", deploy_id: "d1", sha: "abc", done: false, error: "", created_at: "2026-01-01T00:00:00Z" })],
  ["GET", "/sites/s1/deploys", () => Response.json([{ id: "d1", state: "ready", context: "production", branch: "main", commit_ref: "abc", deploy_ssl_url: "https://d1--site.netlify.app", error_message: null, created_at: "2026-01-01T00:00:00Z" }])],
  ["POST", "/sites/s1/deploys/d1/restore", () => Response.json({ id: "d1", state: "ready", context: "production", branch: "main", commit_ref: "abc", deploy_ssl_url: "https://d1--site.netlify.app", error_message: null, created_at: "2026-01-01T00:00:00Z" }, { status: 201 })],
  ["GET", "/sites/s1/submissions", () => Response.json([{ id: "f1", number: 1, email: "ada@example.com", name: "Ada", data: { message: "Hi" }, created_at: "2026-01-01T00:00:00Z" }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-netlify-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Netlify on ${startFake().url}`);
