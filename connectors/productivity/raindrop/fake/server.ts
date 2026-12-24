// A fake Raindrop.io on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the raindrop connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ result: false, error: -1, errorMessage: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/raindrop", () => Response.json({ result: true, item: { _id: 7, link: "https://example.com", title: "Example", excerpt: "", note: "", tags: ["docs"], type: "link", collection: { $id: 3 }, created: "2026-01-01T00:00:00Z" } })],
  ["GET", "/raindrops/0", () => Response.json({ result: true, items: [{ _id: 7, link: "https://example.com", title: "Example", excerpt: "", note: "", tags: ["docs"], type: "link", collection: { $id: 3 }, created: "2026-01-01T00:00:00Z" }] })],
  ["GET", "/collections", () => Response.json({ result: true, items: [{ _id: 3, title: "Docs", count: 4 }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-raindrop-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Raindrop.io on ${startFake().url}`);
