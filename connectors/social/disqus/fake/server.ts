// A fake Disqus on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the disqus connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: 2, response: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/forums/listPosts.json", () => Response.json({ cursor: { hasNext: true, next: "c2", hasPrev: false, prev: null, more: true }, code: 0, response: [{ id: "1", thread: "9", parent: null, author: { name: "Bob" }, message: "<p>Hi</p>", raw_message: "Hi", createdAt: "2026-01-01T00:00:00", likes: 1, isApproved: true, isSpam: false, isDeleted: false }] })],
  ["GET", "/threads/list.json", () => Response.json({ cursor: { hasNext: false, next: "c2" }, code: 0, response: [{ id: "9", title: "Happy", link: "https://example.com/a", identifiers: ["my-id"], posts: 25, likes: 0, isClosed: false, createdAt: "2026-01-01T00:00:00" }] })],
  ["GET", "/forums/details.json", () => Response.json({ code: 0, response: { id: "bobross", name: "Bob Ross", url: null } })],
  ["POST", "/posts/create.json", () => Response.json({ code: 0, response: { id: "1", thread: "9", parent: null, author: { name: "Bob" }, message: "<p>Hi</p>", raw_message: "Hi", createdAt: "2026-01-01T00:00:00", likes: 1, isApproved: true, isSpam: false, isDeleted: false } })],
  ["POST", "/posts/approve.json", () => Response.json({ code: 0, response: [{ id: "2" }, { id: "1" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.query.get("api_secret") === "fake-disqus-secretkey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Disqus on ${startFake().url}`);
