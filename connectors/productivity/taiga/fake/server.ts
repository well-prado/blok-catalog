// A fake Taiga on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the taiga connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ _error_message: message, _error_type: "fake" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/userstories", () => Response.json({ id: 1, ref: 12, subject: "Login", project: 3, status: 2, status_extra_info: { name: "New" }, is_closed: false, assigned_to: null, tags: [["web", null]], version: 4 }, { status: 201 })],
  ["GET", "/userstories", () => Response.json([{ id: 1, ref: 12, subject: "Login", project: 3, status: 2, status_extra_info: { name: "New" }, is_closed: false, assigned_to: null, tags: [["web", null]], version: 4 }])],
  ["GET", "/userstories/1", () => Response.json({ id: 1, ref: 12, subject: "Login", project: 3, status: 2, status_extra_info: { name: "New" }, is_closed: false, assigned_to: null, tags: [["web", null]], version: 4 })],
  ["PATCH", "/userstories/1", () => Response.json({ id: 1, ref: 12, subject: "Login", project: 3, status: 2, status_extra_info: { name: "New" }, is_closed: false, assigned_to: null, tags: [["web", null]], version: 4 })],
  ["POST", "/auth", () => Response.json({ id: 9, username: "ada", auth_token: "session", refresh: "r" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.path === "/auth" ? req.body.password === "fake-taiga-password" : req.headers.get("authorization") === "Bearer session";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Taiga on ${startFake().url}`);
