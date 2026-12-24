// A fake Supadata on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the supadata connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: "fake", message: "Fake", details: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/transcript", () => Response.json({ content: [{ text: "Hi", offset: 0, duration: 1500, lang: "en" }], lang: "en", availableLangs: ["en"] })],
  ["GET", "/transcript/j1", () => Response.json({ status: "completed", content: [{ text: "Hi", offset: 0, duration: 1500, lang: "en" }], lang: "en", availableLangs: ["en"] })],
  ["GET", "/metadata", () => Response.json({ platform: "youtube", type: "video", id: "x", url: "https://www.youtube.com/watch?v=x", title: "Hi", description: null, author: { username: "ada", displayName: "Ada" }, stats: { views: 10, likes: 2, comments: 1, shares: null }, media: { type: "video", duration: 60 }, tags: ["a"], createdAt: "2026-01-01T00:00:00Z" })],
  ["GET", "/youtube/channel/videos", () => Response.json({ videoIds: ["x"], shortIds: [], liveIds: [] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-supadata-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Supadata on ${startFake().url}`);
