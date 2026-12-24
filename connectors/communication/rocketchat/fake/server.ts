// A fake Rocket.Chat on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the rocketchat connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ success: false, error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v1/chat.postMessage", () => Response.json({ ts: 1767225600000, channel: "general", message: { _id: "m1", rid: "r1", msg: "Deployed" }, success: true })],
  ["POST", "/api/v1/chat.react", () => Response.json({ success: true })],
  ["GET", "/api/v1/channels.list", () => Response.json({ channels: [{ _id: "r1", name: "general", usersCount: 3 }], count: 1, offset: 0, total: 1, success: true })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-auth-token") === "fake-rocketchat-authtoken" && req.headers.get("x-user-id") === "fake-rocketchat-userid";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Rocket.Chat on ${startFake().url}`);
