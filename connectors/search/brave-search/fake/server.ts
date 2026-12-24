// A fake Brave Search on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the brave-search connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ type: "ErrorResponse", error: { id: "e1", status, code: "FAKE", detail: message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/web/search", () => Response.json({ type: "search", query: { original: "blok", more_results_available: true }, web: { type: "search", results: [{ title: "Hi", url: "https://example.com", description: "Text", age: "2 days ago" }] } })],
  ["GET", "/news/search", () => Response.json({ type: "news", results: [{ title: "Hi", url: "https://bbc.co.uk/1", description: "Text", age: "1 hour ago", meta_url: { hostname: "bbc.co.uk" }, thumbnail: { src: "https://i" } }] })],
  ["GET", "/llm/context", () => Response.json({ grounding: { generic: [{ url: "https://example.com", title: "Hi", snippets: ["Text"] }], map: [] }, sources: {} })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-subscription-token") === "fake-brave-search-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Brave Search on ${startFake().url}`);
