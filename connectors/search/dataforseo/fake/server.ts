// A fake DataForSEO on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the dataforseo connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status_code: 0, status_message: message, tasks: null });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/serp/google/organic/live/advanced", () => Response.json({ status_code: 20000, cost: 0.002, tasks: [{ status_code: 20000, result: [{ items: [{ type: "organic", rank_group: 1, rank_absolute: 2, title: "Hi", url: "https://example.com/", domain: "example.com", description: "Text" }, { type: "people_also_ask" }] }] }] })],
  ["POST", "/keywords_data/google_ads/search_volume/live", () => Response.json({ status_code: 20000, cost: 0.075, tasks: [{ status_code: 20000, result: [{ keyword: "blok", search_volume: 90, competition: "LOW", cpc: 0.5, monthly_searches: [{ year: 2026, month: 11, search_volume: 110 }] }] }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1kYXRhZm9yc2VvLWxvZ2luOmZha2UtZGF0YWZvcnNlby1wYXNzd29yZA==";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake DataForSEO on ${startFake().url}`);
