// A fake Chatwoot on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the chatwoot connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v1/accounts/fake-chatwoot-accountid/contacts", () => Response.json({ payload: { contact: { id: 1, name: "Ana", email: "ana@example.com", phone_number: "+5511999999999", identifier: "u1", custom_attributes: { plan: "pro" }, created_at: 1770000000 } } })],
  ["GET", "/api/v1/accounts/fake-chatwoot-accountid/contacts/search", () => Response.json({ meta: { count: 1, current_page: "1", has_more: false }, payload: [{ id: 1, name: "Ana", email: "ana@example.com", phone_number: "+5511999999999", identifier: "u1", custom_attributes: { plan: "pro" }, created_at: 1770000000 }] })],
  ["PUT", "/api/v1/accounts/fake-chatwoot-accountid/contacts/1", () => Response.json({ payload: { id: 1, name: "Ana", email: "ana@example.com", phone_number: "+5511999999999", identifier: "u1", custom_attributes: { plan: "pro" }, created_at: 1770000000 } })],
  ["POST", "/api/v1/accounts/fake-chatwoot-accountid/conversations", () => Response.json({ id: 7, inbox_id: 1, status: "open" })],
  ["POST", "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/messages", () => Response.json({ id: 3 })],
  ["GET", "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/messages", () => Response.json({ meta: {}, payload: [{ id: 3, content: "Oi", message_type: 0, private: false, created_at: 1770000000, sender: { name: "Ana" }, attachments: [{ id: 1, data_url: "https://example.com/a.png" }] }] })],
  ["GET", "/api/v1/accounts/fake-chatwoot-accountid/conversations", () => Response.json({ data: { meta: { mine_count: 1, assigned_count: 1, unassigned_count: 0, all_count: 1 }, payload: [{ id: 7, status: "open", inbox_id: 1, meta: { sender: { id: 1, name: "Ana" }, assignee: { id: 2 } }, labels: ["vip"], unread_count: 1, last_activity_at: 1770000000 }] } })],
  ["POST", "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/toggle_status", () => Response.json({ payload: { success: true, conversation_id: 7, current_status: "resolved" } })],
  ["POST", "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/labels", () => Response.json({ payload: ["vip"] })],
  ["POST", "/api/v1/accounts/fake-chatwoot-accountid/conversations/7/assignments", () => Response.json({ id: 2 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("api_access_token") === "fake-chatwoot-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Chatwoot on ${startFake().url}`);
