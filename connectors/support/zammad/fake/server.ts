// A fake Zammad on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the zammad connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const TICKET = { id: 5, number: "96005", title: "Help me!", state_id: 1, priority_id: 2, customer_id: 9, owner_id: 1, updated_at: "2026-12-24T10:00:00Z" };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message, error_human: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v1/tickets", () => Response.json(TICKET, { status: 201 })],
  ["PUT", "/api/v1/tickets/5", () => Response.json(TICKET)],
  ["GET", "/api/v1/tickets/5", () => Response.json(TICKET)],
  ["GET", "/api/v1/ticket_articles/by_ticket/5", () => Response.json([{ id: 9, from: "Ada", sender: "Customer", type: "note", body: "It broke", content_type: "text/plain", internal: false, created_at: "2026-12-24T10:00:00Z" }])],
  ["POST", "/api/v1/ticket_articles", () => Response.json({ id: 37, ticket_id: 5 }, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Token token=fake-zammad-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Zammad on ${startFake().url}`);
