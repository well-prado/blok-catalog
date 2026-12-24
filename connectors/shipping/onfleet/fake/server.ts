// A fake Onfleet on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the onfleet connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: "Fake", message: { error: 1000, message: "Refused", cause: message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/tasks", () => Response.json({ id: "t1", shortId: "ab12", state: 0, trackingURL: "https://onf.lt/ab12", worker: null, completionDetails: {} })],
  ["GET", "/tasks/t2", () => Response.json({ id: "t2", shortId: "cd34", state: 3, trackingURL: "https://onf.lt/cd34", worker: "w1", completionDetails: { success: true } })],
  ["DELETE", "/tasks/t1", () => new Response(null, { status: 200 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1vbmZsZWV0LWFwaWtleTo=";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Onfleet on ${startFake().url}`);
