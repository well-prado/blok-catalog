// A fake Apify on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the apify connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { type: "fake", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/actors/apify~website-content-crawler/runs", () => Response.json({ data: { id: "r1", actId: "a1", status: "RUNNING", statusMessage: "Crawled 1/5 pages", defaultDatasetId: "d1", defaultKeyValueStoreId: "k1", startedAt: "2026-01-01T00:00:00Z", finishedAt: null, usageTotalUsd: 0.01 } })],
  ["GET", "/actor-runs/r1", () => Response.json({ data: { id: "r1", actId: "a1", status: "TIMED-OUT", statusMessage: "Crawled 1/5 pages", defaultDatasetId: "d1", defaultKeyValueStoreId: "k1", startedAt: "2026-01-01T00:00:00Z", finishedAt: null, usageTotalUsd: 0.01 } })],
  ["GET", "/datasets/d1/items", () => Response.json([{ title: "Hi" }], { headers: { "x-apify-pagination-total": "2" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-apify-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Apify on ${startFake().url}`);
