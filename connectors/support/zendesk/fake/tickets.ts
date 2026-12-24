// A fake Zendesk on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/tickets.ts   (prints its URL; bind it as the zendesk connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: "Refused", description: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api/v2/tickets/12.json", () => Response.json({ ticket: { id: 12, subject: "Help", description: "It broke", status: "open", priority: null, type: null, requester_id: 5, assignee_id: null, group_id: 1, tags: ["vip"], created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" } })],
  ["GET", "/api/v2/search.json", () => Response.json({ results: [{ id: 12, subject: "Help", description: "It broke", status: "open", priority: null, type: null, requester_id: 5, assignee_id: null, group_id: 1, tags: ["vip"], created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" }], count: 1, next_page: null })],
  ["PUT", "/api/v2/tickets/12.json", () => Response.json({ ticket: { id: 12, subject: "Help", description: "It broke", status: "open", priority: null, type: null, requester_id: 5, assignee_id: null, group_id: 1, tags: ["vip"], created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" } })],
  ["GET", "/api/v2/tickets/12/comments.json", () => Response.json({ comments: [{ id: 1, author_id: 5, plain_body: "It broke", html_body: "<p>It broke</p>", public: true, created_at: "2026-12-01T00:00:00Z", attachments: [] }], meta: { has_more: true, after_cursor: "abc" } })],
  ["POST", "/api/v2/users/create_or_update.json", () => Response.json({ user: { id: 5, email: "ana@example.com" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS16ZW5kZXNrLWVtYWlsL3Rva2VuOmZha2UtemVuZGVzay1hcGl0b2tlbg==";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Zendesk on ${startFake().url}`);
