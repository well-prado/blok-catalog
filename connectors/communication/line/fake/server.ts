// A fake LINE on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the line connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, details: [] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/bot/message/push", () => Response.json({ sentMessages: [{ id: "m1", quoteToken: "q1" }, { id: "m2" }] })],
  ["POST", "/v2/bot/message/multicast", () => Response.json({})],
  ["POST", "/v2/bot/message/broadcast", () => Response.json({})],
  ["POST", "/v2/bot/message/reply", () => Response.json({ sentMessages: [{ id: "m3" }] })],
  ["GET", "/v2/bot/profile/U1", () => Response.json({ userId: "U1", displayName: "Taro", language: "ja" })],
  ["GET", "/v2/bot/message/m1/content", () => new Response("hello", { headers: { "content-type": "image/jpeg" } })],
  ["GET", "/v2/bot/message/quota", () => Response.json({ type: "limited", value: 1000 })],
  ["GET", "/v2/bot/message/quota/consumption", () => Response.json({ totalUsage: 42 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-line-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake LINE on ${startFake().url}`);
