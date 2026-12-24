// A fake Storyblok on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the storyblok connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/spaces/288/stories", () => Response.json({ story: { id: 13, uuid: "u", name: "Hello", slug: "hello", full_slug: "blog/hello", published: true, updated_at: "2026-01-01T00:00:00Z", content: { component: "page", body: [] } } }, { status: 201 })],
  ["PUT", "/v1/spaces/288/stories/13", () => Response.json({ story: { id: 13, uuid: "u", name: "Hello", slug: "hello", full_slug: "blog/hello", published: true, updated_at: "2026-01-01T00:00:00Z", content: { component: "page", body: [] } } })],
  ["GET", "/v1/spaces/288/stories", () => Response.json({ stories: [{ id: 13, uuid: "u", name: "Hello", slug: "hello", full_slug: "blog/hello", published: true, updated_at: "2026-01-01T00:00:00Z", content: { component: "page", body: [] } }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-storyblok-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Storyblok on ${startFake().url}`);
