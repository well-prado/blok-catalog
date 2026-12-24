// A fake the YouTube Data API on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/youtube/v3/search", () => Response.json({ items: [{ id: { kind: "youtube#video", videoId: "v1" }, snippet: { title: "BLOK", description: "Hi", channelId: "c1", channelTitle: "Ada", publishedAt: "2026-12-01T00:00:00Z" } }], nextPageToken: "n1" })],
  ["GET", "/youtube/v3/videos", () => Response.json({ items: [{ id: "v1", snippet: { title: "BLOK", description: "Hi", channelTitle: "Ada" }, contentDetails: { duration: "PT4M13S" }, statistics: { viewCount: "120", likeCount: "9" } }] })],
  ["GET", "/youtube/v3/commentThreads", () => Response.json({ items: [{ id: "c1", snippet: { totalReplyCount: 0, topLevelComment: { snippet: { authorDisplayName: "@bob", textDisplay: "Nice", likeCount: 2, publishedAt: "2026-12-01T00:00:00Z" } } } }] })],
  ["POST", "/youtube/v3/comments", () => Response.json({ id: "c1.r1" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-youtube-accesstoken" || req.headers.get("x-goog-api-key") === "fake-youtube-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake the YouTube Data API on ${startFake().url}`);
