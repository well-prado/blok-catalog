// A fake YouTube on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/channel.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/youtube/v3/playlistItems", () => Response.json({ id: "i9" })],
  ["GET", "/youtube/v3/playlistItems", (req) => Response.json(req.query.get("videoId") === "v9" ? { items: [] } : { items: [{ id: "i1", snippet: { title: "Demo", position: 0 }, contentDetails: { videoId: "v1", videoPublishedAt: "2026-12-01T00:00:00Z" } }], nextPageToken: "n" })],
  ["POST", "/upload/youtube/v3/videos", () => Response.json({ id: "v1" })],
  ["GET", "/youtube/v3/videos", () => Response.json({ items: [{ id: "v1", snippet: { title: "Old", description: "D", tags: ["a"], categoryId: "22", channelId: "c" }, status: { privacyStatus: "private", license: "youtube", selfDeclaredMadeForKids: false, uploadStatus: "processed" } }] })],
  ["PUT", "/youtube/v3/videos", () => Response.json({ id: "v1" })],
  ["GET", "/youtube/v3/channels", () => Response.json({ items: [{ id: "UC1", snippet: { title: "Blok", customUrl: "@blok" }, statistics: { subscriberCount: "5", viewCount: "90", videoCount: "3", hiddenSubscriberCount: false }, contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] })],
  ["GET", "/youtube/v3/playlistItems", () => Response.json({ items: [{ id: "i1", snippet: { title: "Demo", position: 0 }, contentDetails: { videoId: "v1", videoPublishedAt: "2026-12-01T00:00:00Z" } }], nextPageToken: "n" })],
  ["POST", "/youtube/v3/playlists", () => Response.json({ id: "PL1" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-youtube-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake YouTube on ${startFake().url}`);
