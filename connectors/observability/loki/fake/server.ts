// A fake Grafana Loki on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the loki connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status: "error", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/loki/api/v1/push", () => new Response(null, { status: 204 })],
  ["GET", "/loki/api/v1/query_range", () => Response.json({ status: "success", data: { resultType: "streams", result: [{ stream: { app: "loja" }, values: [["1767225600000000000", "um"]] }, { stream: { app: "loja", level: "error" }, values: [["1767225601123456700", "dois"]] }] } })],
  ["GET", "/loki/api/v1/query", () => Response.json({ status: "success", data: { resultType: "vector", result: [{ metric: { level: "error" }, value: [1770000000.5, "3"] }] } })],
  ["GET", "/loki/api/v1/label/app/values", () => Response.json({ status: "success", data: ["loja"] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => true;

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Grafana Loki on ${startFake().url}`);
