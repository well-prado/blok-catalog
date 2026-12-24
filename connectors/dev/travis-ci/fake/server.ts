// A fake Travis CI on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the travis-ci connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ "@type": "error", error_type: "fake", error_message: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/repo/acme/api/requests", () => Response.json({ '@type': 'pending', remaining_requests: 1, request: { id: 44, message: null, branch: 'main' } }, { status: 202 })],
  ["POST", "/repo/*/requests", () => Response.json({ '@type': 'pending', remaining_requests: 1, request: { id: 44, message: null, branch: 'main' } }, { status: 202 })],
  ["GET", "/repo/*/builds", () => Response.json({ builds: [{ id: 5, number: "12", state: "passed", event_type: "push", duration: 60, branch: { name: "main" }, started_at: "2026-01-01T00:00:00Z", finished_at: "2026-01-01T00:00:00Z" }] })],
  ["POST", "/build/5/restart", () => Response.json({ "@type": "pending", state_change: "restart" }, { status: 202 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "token fake-travis-ci-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Travis CI on ${startFake().url}`);
