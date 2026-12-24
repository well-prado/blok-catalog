// A fake the Google Chat API on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/spaces/A1/messages", () => Response.json({ name: "spaces/A1/messages/m1", thread: { name: "spaces/A1/threads/t1" } })],
  ["GET", "/v1/spaces", () => Response.json({ spaces: [{ name: "spaces/A1", displayName: "Ops", spaceType: "SPACE" }] })],
  ["GET", "/v1/spaces/A1/messages", () => Response.json({ messages: [{ name: "spaces/A1/messages/m1", text: "Hi", sender: { name: "users/1" }, thread: { name: "spaces/A1/threads/t1" }, createTime: "2026-12-24T10:00:00Z" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-chat-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake the Google Chat API on ${startFake().url}`);
