// A fake Postiz on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the postiz connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ msg: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/integrations", () => Response.json([{ id: "ch1", name: "Loja", identifier: "x", picture: "https://example.com/a.jpg", disabled: false, profile: "loja" }])],
  ["POST", "/posts", () => Response.json([{ postId: "p1", integration: "ch1" }])],
  ["GET", "/posts", () => Response.json({ posts: [{ id: "p1", content: "Oi", publishDate: "2026-01-01T00:00:00Z", releaseURL: "https://x.com/loja/status/1", state: "PUBLISHED", integration: { id: "ch1", providerIdentifier: "x", name: "Loja" } }] })],
  ["DELETE", "/posts/p1", () => Response.json({ id: "p1" })],
  ["GET", "/find-slot/ch1", () => Response.json({ date: "2026-01-01T10:00:00" })],
  ["POST", "/upload-from-url", () => Response.json({ id: "f1", name: "a.png", path: "https://uploads.postiz.com/a.png" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-postiz-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Postiz on ${startFake().url}`);
