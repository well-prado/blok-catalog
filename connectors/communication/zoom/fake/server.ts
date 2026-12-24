// A fake Zoom on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the zoom connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: 300, message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/users/me/meetings", () => Response.json({ id: 85746065, join_url: "https://zoom.us/j/85746065", start_url: "https://zoom.us/s/85746065", password: "pw" }, { status: 201 })],
  ["DELETE", "/v2/meetings/85746065", () => new Response(null, { status: 204 })],
  ["GET", "/v2/users/me/meetings", () => Response.json({ meetings: [{ id: 85, topic: "Demo", start_time: "2027-01-10T17:00:00Z", duration: 30, join_url: "https://zoom.us/j/85" }], next_page_token: "" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-zoom-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Zoom on ${startFake().url}`);
