// A fake Matrix on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the matrix connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errcode: "M_FAKE", error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["PUT", "/_matrix/client/v3/rooms/!r1%3Aexample.org/send/m.room.message/run_1%3Astep", () => Response.json({ event_id: "$e1" })],
  ["GET", "/_matrix/client/v3/rooms/!r1%3Aexample.org/messages", () => Response.json({ start: "a", end: "b", chunk: [{ type: "m.room.message", event_id: "$e1", sender: "@ada:example.org", origin_server_ts: 1767225600000, content: { msgtype: "m.text", body: "Hi" } }, { type: "m.room.member", event_id: "$e0", sender: "@ada:example.org", origin_server_ts: 1, content: {} }] })],
  ["POST", "/_matrix/client/v3/join/%23ops%3Aexample.org", () => Response.json({ room_id: "!r1:example.org" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-matrix-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Matrix on ${startFake().url}`);
