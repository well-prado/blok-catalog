// A fake Google Cloud Natural Language on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/documents:analyzeSentiment", () => Response.json({ documentSentiment: { score: 0.9, magnitude: 0.9 }, languageCode: "en", sentences: [{ text: { content: "I love it.", beginOffset: 0 }, sentiment: { score: 0.9, magnitude: 0.9 } }], languageSupported: true })],
  ["POST", "/v2/documents:analyzeEntities", () => Response.json({ entities: [{ name: "London", type: "LOCATION", metadata: { wikipedia_url: "https://en.wikipedia.org/wiki/London" }, mentions: [{}] }], languageCode: "en" })],
  ["POST", "/v2/documents:classifyText", () => Response.json({ categories: [{ name: "/Sports", confidence: 0.9 }], languageCode: "en" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-language-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Google Cloud Natural Language on ${startFake().url}`);
