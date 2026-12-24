// A fake Intercom on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/inbox.ts   (prints its URL; bind it as the intercom connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ type: "error.list", errors: [{ code: "fake", message }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/contacts/search", (req) => {
    const search = req.path.endsWith("/search");
    return Response.json(search ? { data: [{ type: "contact", id: "c1", external_id: "42", email: "ana@example.com", name: "Ana", role: "user", custom_attributes: { plan: "pro" }, created_at: 1700000000 }], total_count: 1, pages: { next: { starting_after: "abc" } } } : { type: "contact", id: "c1", external_id: "42", email: "ana@example.com", name: "Ana", role: "user", custom_attributes: { plan: "pro" }, created_at: 1700000000 });
  }],
  ["POST", "/contacts", (req) => {
    const search = req.path.endsWith("/search");
    return Response.json(search ? { data: [{ type: "contact", id: "c1", external_id: "42", email: "ana@example.com", name: "Ana", role: "user", custom_attributes: { plan: "pro" }, created_at: 1700000000 }], total_count: 1, pages: { next: { starting_after: "abc" } } } : { type: "contact", id: "c1", external_id: "42", email: "ana@example.com", name: "Ana", role: "user", custom_attributes: { plan: "pro" }, created_at: 1700000000 });
  }],
  ["PUT", "/contacts/c1", (req) => {
    const search = req.path.endsWith("/search");
    return Response.json(search ? { data: [{ type: "contact", id: "c1", external_id: "42", email: "ana@example.com", name: "Ana", role: "user", custom_attributes: { plan: "pro" }, created_at: 1700000000 }], total_count: 1, pages: { next: { starting_after: "abc" } } } : { type: "contact", id: "c1", external_id: "42", email: "ana@example.com", name: "Ana", role: "user", custom_attributes: { plan: "pro" }, created_at: 1700000000 });
  }],
  ["POST", "/tags", () => Response.json({ type: "tag", id: "t1", name: "vip" })],
  ["POST", "/contacts/c1/tags", () => Response.json({ type: "tag", id: "t1" })],
  ["POST", "/conversations/search", () => Response.json({ conversations: [{ id: "9", title: null, state: "open", read: false, priority: "not_priority", contacts: { contacts: [{ id: "c1" }] }, admin_assignee_id: 7, source: { body: "<p>Help</p>" }, created_at: 1, updated_at: 2 }], total_count: 1 })],
  ["POST", "/conversations/9/reply", () => Response.json({ id: "9" })],
  ["POST", "/conversations/9/parts", () => Response.json({ id: "9", state: "closed" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-intercom-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Intercom on ${startFake().url}`);
