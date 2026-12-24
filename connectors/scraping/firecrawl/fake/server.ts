// A fake Firecrawl on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the firecrawl connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ success: false, error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/scrape", () => Response.json({ success: true, data: { markdown: "# Hi", links: ["https://a"], json: { price: 5 }, metadata: { title: "Hi", sourceURL: "https://example.com", url: "https://example.com/", statusCode: 200 } } })],
  ["POST", "/search", () => Response.json({ success: true, data: { web: [{ title: "Hi", description: "Text", url: "https://example.com", markdown: "# Hi" }] } })],
  ["POST", "/map", () => Response.json({ success: true, links: [{ url: "https://example.com/a", title: "A" }] })],
  ["POST", "/crawl", () => Response.json({ success: true, id: "c1", url: "https://api.firecrawl.dev/v2/crawl/c1" })],
  ["GET", "/crawl/c1", () => Response.json({ status: "scraping", total: 3, completed: 2, next: "https://api.firecrawl.dev/v2/crawl/c1?skip=20", data: [{ markdown: "# Hi", metadata: { title: "Hi", sourceURL: "https://example.com", url: "https://example.com/", statusCode: 200 } }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-firecrawl-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Firecrawl on ${startFake().url}`);
