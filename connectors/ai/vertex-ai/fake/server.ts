// A fake Vertex AI on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the vertex connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-3-flash:generateContent", (req) => Response.json({ candidates: [{ content: { role: "model", parts: [{ text: "hmm", thought: true }, { text: req.body.generationConfig.responseJsonSchema ? '{"n":1}' : `echo: ${req.body.contents.at(-1).parts[0].text}` }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 3, thoughtsTokenCount: 2 }, modelVersion: "gemini-3-flash" })],
  ["POST", "/v1/projects/fake-vertex-ai-project/locations/us-central1/publishers/google/models/gemini-embedding-001:predict", (req) => Response.json({ predictions: req.body.instances.map((_: unknown, k: number) => ({ embeddings: { values: [k, 0.5], statistics: { token_count: 2, truncated: false } } })) })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-vertex-ai-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Vertex AI on ${startFake().url}`);
