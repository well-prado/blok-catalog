// A fake Help Scout on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the helpscout connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ logRef: "x", message, _embedded: { errors: [] } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/conversations", () => new Response(null, { status: 201, headers: { "resource-id": "123" } })],
  ["POST", "/v2/conversations/123/reply", () => new Response(null, { status: 201, headers: { "resource-id": "567" } })],
  ["GET", "/v2/conversations", () => Response.json({ _embedded: { conversations: [{ id: 10, number: 12, subject: "Help", status: "active", mailboxId: 85, primaryCustomer: { id: 9, email: "ada@example.com" }, tags: [{ id: 1, tag: "vip" }], createdAt: "2026-01-01T00:00:00Z" }] }, page: { size: 25, totalElements: 1, totalPages: 1, number: 1 } })],
  ["POST", "/v2/oauth2/token", () => Response.json({ token_type: "bearer", access_token: "session", expires_in: 172800 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.path === "/v2/oauth2/token" || req.headers.get("authorization") === "Bearer session";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Help Scout on ${startFake().url}`);
