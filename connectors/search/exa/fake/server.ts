// A fake Exa on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the exa connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ requestId: "q1", error: message, tag: "FAKE" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/search", () => Response.json({ requestId: "q1", results: [{ title: "Hi", url: "https://example.com", publishedDate: "2026-01-01T00:00:00Z", author: null, text: "Body", highlights: ["Bo"], summary: "Short" }] })],
  ["POST", "/contents", () => Response.json({ results: [{ title: "Hi", url: "https://example.com", publishedDate: "2026-01-01T00:00:00Z", author: null, text: "Body", highlights: ["Bo"], summary: "Short" }], statuses: [{ id: "https://example.com", status: "success" }, { id: "https://nope", status: "error", error: { tag: "CRAWL_NOT_FOUND", httpStatusCode: 404 } }] })],
  ["POST", "/answer", () => Response.json({ answer: "Brasília", citations: [{ id: "x", title: "Hi", url: "https://example.com" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-exa-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Exa on ${startFake().url}`);
