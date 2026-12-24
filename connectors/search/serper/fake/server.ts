// A fake Serper on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the serper connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, statusCode: status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/search", () => Response.json({ searchParameters: { q: "blok" }, answerBox: { snippet: "It is." }, organic: [{ title: "Hi", link: "https://example.com", snippet: "Text", position: 1 }], peopleAlsoAsk: [{ question: "Why?", snippet: "So.", title: "Hi", link: "https://example.com" }], relatedSearches: [{ query: "blok 3" }], credits: 1 })],
  ["POST", "/news", () => Response.json({ news: [{ title: "Hi", link: "https://bbc.co.uk/1", snippet: "Text", date: "2 hours ago", source: "BBC", position: 1 }], credits: 1 })],
  ["POST", "/places", () => Response.json({ places: [{ position: 1, title: "Pão", address: "Rua A, 1", latitude: -22.9, longitude: -47.1, rating: 4.7, ratingCount: 120, category: "Bakery", phoneNumber: "+55 19 3333", website: "https://pao", cid: "123" }], credits: 1 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-serper-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Serper on ${startFake().url}`);
