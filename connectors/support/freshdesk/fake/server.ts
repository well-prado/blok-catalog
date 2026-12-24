// A fake Freshdesk on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the freshdesk connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ description: message, errors: [{ field: "email", message: "It should be a valid email", code: "invalid_value" }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v2/tickets", () => Response.json({ id: 7, subject: "Help", status: 2, priority: 1, requester_id: 9, updated_at: "2026-01-01T00:00:00Z" }, { status: 201 })],
  ["POST", "/api/v2/tickets/7/reply", () => Response.json({ id: 5 }, { status: 201 })],
  ["PUT", "/api/v2/tickets/7", () => Response.json({ id: 7, subject: "Help", status: 4, priority: 1, requester_id: 9, updated_at: "2026-01-01T00:00:00Z" })],
  ["GET", "/api/v2/tickets", () => Response.json([{ id: 7, subject: "Help", status: 2, priority: 1, requester_id: 9, updated_at: "2026-01-01T00:00:00Z" }], { headers: { link: '<https://x.freshdesk.com/api/v2/tickets?page=2>; rel="next"' } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1mcmVzaGRlc2stYXBpa2V5Olg=";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Freshdesk on ${startFake().url}`);
