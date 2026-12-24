// A fake Discourse on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the discourse connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [message], error_type: "fake" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/posts.json", () => Response.json({ id: 9, topic_id: 4, topic_slug: "release-notes-for-may", post_number: 1 })],
  ["GET", "/search.json", () => Response.json({ posts: [{ id: 9, username: "ada", topic_id: 4, blurb: "All of it" }], topics: [{ id: 4, title: "Release notes", slug: "release-notes", created_at: "2026-01-01T00:00:00Z" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("api-key") === "fake-discourse-apikey" && req.headers.get("api-username") === "fake-discourse-username";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Discourse on ${startFake().url}`);
