// A fake Pexels on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the pexels connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status, code: "Refused", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v1/search", () => Response.json({ page: 1, per_page: 5, total_results: 100, next_page: "https://api.pexels.com/v1/search?page=2", photos: [{ id: 1, width: 4000, height: 3000, url: "https://www.pexels.com/photo/1/", photographer: "Ana", photographer_url: "https://www.pexels.com/@ana", photographer_id: 9, avg_color: "#000", liked: false, alt: "A cat", src: { original: "https://images.pexels.com/1.jpeg", large2x: "https://images.pexels.com/1-l2.jpeg", large: "https://images.pexels.com/1-l.jpeg", medium: "https://images.pexels.com/1-m.jpeg", small: "https://images.pexels.com/1-s.jpeg", portrait: "https://images.pexels.com/1-p.jpeg", landscape: "https://images.pexels.com/1-w.jpeg", tiny: "https://images.pexels.com/1-t.jpeg" } }] })],
  ["GET", "/v1/curated", () => Response.json({ page: 1, per_page: 1, photos: [{ id: 1, width: 4000, height: 3000, url: "https://www.pexels.com/photo/1/", photographer: "Ana", photographer_url: "https://www.pexels.com/@ana", photographer_id: 9, avg_color: "#000", liked: false, alt: "A cat", src: { original: "https://images.pexels.com/1.jpeg", large2x: "https://images.pexels.com/1-l2.jpeg", large: "https://images.pexels.com/1-l.jpeg", medium: "https://images.pexels.com/1-m.jpeg", small: "https://images.pexels.com/1-s.jpeg", portrait: "https://images.pexels.com/1-p.jpeg", landscape: "https://images.pexels.com/1-w.jpeg", tiny: "https://images.pexels.com/1-t.jpeg" } }] })],
  ["GET", "/videos/search", () => Response.json({ page: 1, per_page: 1, total_results: 9, next_page: "https://api.pexels.com/videos/search?page=2", videos: [{ id: 2, width: 1080, height: 1920, url: "https://www.pexels.com/video/2/", image: "https://images.pexels.com/2.jpeg", duration: 8, user: { id: 1, name: "Bia", url: "https://www.pexels.com/@bia" }, video_files: [{ id: 1, quality: "sd", file_type: "video/mp4", width: 540, height: 960, link: "https://videos.pexels.com/s.mp4" }, { id: 2, quality: "hd", file_type: "video/mp4", width: 1080, height: 1920, link: "https://videos.pexels.com/h.mp4" }] }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-pexels-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Pexels on ${startFake().url}`);
