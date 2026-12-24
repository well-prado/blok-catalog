// A fake JSON2Video on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the json2video connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ success: false, message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/movies", () => Response.json({ success: true, project: "JkGxEoPRF9EgRb32", timestamp: "2026-01-01T00:00:00Z" })],
  ["GET", "/movies", () => Response.json({ success: true, movie: { success: true, status: "done", message: "", project: "JkGxEoPRF9EgRb32", url: "https://assets.json2video.com/a.mp4", thumbnail: "https://assets.json2video.com/a.jpg", duration: 10.5, "client-data": { order: 1 } }, remaining_quota: { time: 100 } })],
  ["POST", "/reels", () => Response.json({ success: true, reel: { id: "r_1", type: "photo", status: "running", stage: "script", title: null, video: null, error: null } }, { status: 202 })],
  ["GET", "/reels/r_1", () => Response.json({ success: true, reel: { id: "r_1", type: "photo", status: "done", title: "Octopuses", video: { url: "https://assets.json2video.com/r.mp4" }, error: null } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-json2video-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake JSON2Video on ${startFake().url}`);
