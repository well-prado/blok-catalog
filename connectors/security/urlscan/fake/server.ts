// A fake urlscan.io on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the urlscan connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v1/scan", () => Response.json({ message: "Submission successful", uuid: "u1", result: "https://urlscan.io/result/u1/", api: "https://urlscan.io/api/v1/result/u1/", visibility: "private" })],
  ["GET", "/api/v1/result/u1/", () => Response.json({ verdicts: { overall: { score: 100, categories: ["phishing"], brands: ["acme"], malicious: true } }, page: { url: "https://example.com/", domain: "example.com", ip: "192.0.2.1", country: "US", title: "Example" }, task: { uuid: "u1", screenshotURL: "https://urlscan.io/screenshots/u1.png" } })],
  ["GET", "/api/v1/search/", () => Response.json({ results: [{ _id: "u1", sort: [1767225600000, "u1"], page: { url: "https://example.com/", domain: "example.com" }, task: { time: "2026-01-01T00:00:00.000Z" } }], total: 2, has_more: true })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("api-key") === "fake-urlscan-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake urlscan.io on ${startFake().url}`);
