// A fake Slack on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/workspace.ts   (prints its URL; bind it as the slack connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ ok: false, error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/conversations.history", () => Response.json({ ok: true, messages: [{ type: "message", user: "U1", text: "hello", ts: "1700000000.000100", thread_ts: "1700000000.000100", reply_count: 2 }], has_more: true, response_metadata: { next_cursor: "abc" } })],
  ["GET", "/conversations.replies", () => Response.json({ ok: true, messages: [{ type: "message", user: "U1", text: "hello", ts: "1700000000.000100", thread_ts: "1700000000.000100", reply_count: 2 }], has_more: false })],
  ["POST", "/chat.delete", () => Response.json({ ok: true, channel: "C1", ts: "1700000000.000100" })],
  ["POST", "/reactions.add", () => Response.json({ ok: true })],
  ["GET", "/conversations.list", () => Response.json({ ok: true, channels: [{ id: "C1", name: "general", is_private: false, is_archived: false, is_member: true, topic: { value: "news" }, num_members: 4 }], response_metadata: { next_cursor: "" } })],
  ["POST", "/conversations.create", () => Response.json({ ok: true, channel: { id: "C9", name: "launch-2027" } })],
  ["POST", "/conversations.invite", () => Response.json({ ok: true, channel: { id: "C1", name: "general", is_private: false, is_archived: false, is_member: true, topic: { value: "news" }, num_members: 4 } })],
  ["GET", "/users.lookupByEmail", () => Response.json({ ok: true, user: { id: "U1", name: "ada", deleted: false, is_bot: false, tz: "America/Sao_Paulo", real_name: "Ada L", profile: { email: "ada@example.com" } } })],
  ["GET", "/users.info", () => Response.json({ ok: true, user: { id: "U1", name: "ada", deleted: false, is_bot: false, tz: "America/Sao_Paulo", real_name: "Ada L", profile: { email: "ada@example.com" } } })],
  ["GET", "/users.list", () => Response.json({ ok: true, members: [{ id: "U1", name: "ada", deleted: false, is_bot: false, tz: "America/Sao_Paulo", real_name: "Ada L", profile: { email: "ada@example.com" } }], response_metadata: { next_cursor: "" } })],
  ["GET", "/files.getUploadURLExternal", (req) => Response.json({ ok: true, upload_url: `http://${req.headers.get("host")}/upload/v1/abc`, file_id: "F1" })],
  ["POST", "/upload/v1/abc", () => new Response("OK - 2")],
  ["POST", "/files.completeUploadExternal", () => Response.json({ ok: true, files: [{ id: "F1" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.path === "/upload/v1/abc" || req.headers.get("authorization") === "Bearer fake-slack-bottoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Slack on ${startFake().url}`);
