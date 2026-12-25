// A fake Opsgenie on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the opsgenie connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (_status: number, message: string): unknown => ({ message, took: 0.1, requestId: "r" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/alerts", () => Response.json({result: "Request will be processed", took: 0.1, requestId: "req-1"}, { status: 202 })],
  ["POST", "/v2/alerts/disk-db1/acknowledge", () => Response.json({result: "Request will be processed", took: 0.1, requestId: "req-1"}, { status: 202 })],
  ["POST", "/v2/alerts/disk-db1/close", () => Response.json({result: "Request will be processed", took: 0.1, requestId: "req-1"}, { status: 202 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "GenieKey fake-opsgenie-key";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Opsgenie on ${startFake().url}`);
