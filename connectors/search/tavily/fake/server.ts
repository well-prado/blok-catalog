// A fake Tavily on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the tavily connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ detail: { error: message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/search", () => Response.json({ query: "blok framework", answer: "It is.", images: [], results: [{ title: "Hi", url: "https://example.com", content: "Text", score: 0.9, raw_content: null }], response_time: 1 })],
  ["POST", "/extract", () => Response.json({ results: [{ url: "https://example.com", raw_content: "# Hi", images: [] }], failed_results: [{ url: "https://nope", error: "Failed to retrieve content" }] })],
  ["POST", "/crawl", () => Response.json({ base_url: "https://example.com", results: [{ url: "https://example.com/a", raw_content: "# A" }] })],
  ["POST", "/map", () => Response.json({ base_url: "https://example.com", results: ["https://example.com/a"] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-tavily-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Tavily on ${startFake().url}`);
