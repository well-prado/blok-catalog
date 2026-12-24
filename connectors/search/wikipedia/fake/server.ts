// A fake Wikipedia on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the wikipedia connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: "fake", info: message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/w/api.php", (req) => Response.json(req.query.get("list") === "search"
    ? { batchcomplete: true, query: { searchinfo: { totalhits: 900 }, search: [{ ns: 0, title: "Ada Lovelace", pageid: 974, size: 1, wordcount: 9000, snippet: '<span class="searchmatch">Ada</span> &quot;Countess&quot;', timestamp: "2026-01-01T00:00:00Z" }] } }
    : req.query.get("titles") === "Nobody" ? { batchcomplete: true, query: { pages: [{ ns: 0, title: "Nobody", missing: true }] } }
    : { batchcomplete: true, query: { redirects: [{ from: "Ada", to: "Ada Lovelace" }], pages: [{ pageid: 974, ns: 0, title: "Ada Lovelace", extract: "Ada was a mathematician.", fullurl: "https://en.wikipedia.org/wiki/Ada_Lovelace", touched: "2026-01-01T00:00:00Z" }] } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => (req.headers.get("user-agent") ?? "").includes("fake-wikipedia-contact");

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Wikipedia on ${startFake().url}`);
