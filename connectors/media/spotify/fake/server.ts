// A fake Spotify on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the spotify connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const TRACK = { id: "t1", uri: "spotify:track:t1", name: "Aquarela", artists: [{ name: "Toquinho" }], album: { name: "Aquarela" }, duration_ms: 250000, external_urls: { spotify: "https://open.spotify.com/track/t1" } };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { status, message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/search", () => Response.json({ tracks: { items: [TRACK], total: 1 } })],
  ["POST", "/me/playlists", () => Response.json({ id: "p1", external_urls: { spotify: "https://open.spotify.com/playlist/p1" } }, { status: 201 })],
  ["POST", "/playlists/p1/items", () => Response.json({ snapshot_id: "s1" })],
  ["GET", "/me/player/recently-played", () => Response.json({ items: [{ track: TRACK, played_at: "2026-12-24T10:00:00Z" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-spotify-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Spotify on ${startFake().url}`);
