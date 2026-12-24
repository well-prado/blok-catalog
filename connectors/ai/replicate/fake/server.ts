// A fake Replicate on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the replicate connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ title: "Refused", detail: message, status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/predictions", () => Response.json({ id: "p1", model: "black-forest-labs/flux-schnell", version: "hidden", input: { prompt: "a cat" }, output: null, error: null, status: "processing", created_at: "2026-01-01T00:00:00Z", urls: { get: "https://api.replicate.com/v1/predictions/p1" } })],
  ["GET", "/predictions/p1", () => Response.json({ id: "p1", model: "black-forest-labs/flux-schnell", version: "hidden", input: { prompt: "a cat" }, output: ["https://replicate.delivery/a.png"], error: null, status: "succeeded", created_at: "2026-01-01T00:00:00Z", urls: { get: "https://api.replicate.com/v1/predictions/p1" } })],
  ["POST", "/predictions/p1/cancel", () => Response.json({ id: "p1", model: "black-forest-labs/flux-schnell", version: "hidden", input: { prompt: "a cat" }, output: null, error: null, status: "canceled", created_at: "2026-01-01T00:00:00Z", urls: { get: "https://api.replicate.com/v1/predictions/p1" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-replicate-apitoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Replicate on ${startFake().url}`);
