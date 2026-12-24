// A fake Twist on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the twist connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error_uuid: "u", error_code: 20, error_extra: {}, error_string: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/threads/add", () => Response.json({ id: 32038, title: "Deploys", content: "Done", channel_id: 6984, creator: 1, comment_count: 2 })],
  ["POST", "/comments/add", () => Response.json({ id: 206113, thread_id: 32038, content: "OK" })],
  ["GET", "/threads/get", () => Response.json([{ id: 32038, title: "Deploys", content: "Done", channel_id: 6984, creator: 1, comment_count: 2 }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-twist-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Twist on ${startFake().url}`);
