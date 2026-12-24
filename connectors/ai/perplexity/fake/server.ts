// A fake Perplexity on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the perplexity connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { message, type: "fake", code: status } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/agent", () => Response.json({ id: "r1", status: "completed", model: "m1", output: [{ type: "search_results", queries: ["blok"], results: [{ id: 1, url: "https://example.com", title: "BLOK", snippet: "A framework", date: "2026-12-01" }, { id: 2, url: "https://example.com", title: "BLOK", snippet: "Again" }] }, { type: "message", role: "assistant", content: [{ type: "output_text", text: '{"a":1}' }] }], usage: { input_tokens: 9, output_tokens: 5 } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-perplexity-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Perplexity on ${startFake().url}`);
