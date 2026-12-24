// A fake Notion on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/workspace.ts   (prints its URL; bind it as the notion connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ object: "error", status, code: "error", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v1/pages/p1", () => Response.json({ object: "page", id: "p1", url: "https://notion.so/p1", parent: { type: "workspace", workspace: true }, archived: false, created_time: "2026-12-01T00:00:00Z", last_edited_time: "2026-12-02T00:00:00Z", properties: { Name: { type: "title", title: [{ plain_text: "The " }, { plain_text: "plan" }] } } })],
  ["GET", "/v1/blocks/p1/children", () => Response.json({ results: [{ id: "b1", type: "paragraph", has_children: false, paragraph: { rich_text: [{ plain_text: "Hi" }] } }, { id: "b2", type: "divider", has_children: false, divider: {} }], next_cursor: null })],
  ["PATCH", "/v1/blocks/p1/children", () => Response.json({ results: [{ id: "b1" }, { id: "b2" }] })],
  ["POST", "/v1/pages", () => Response.json({ object: "page", id: "p1", url: "https://notion.so/p1", parent: { type: "workspace", workspace: true }, archived: false, created_time: "2026-12-01T00:00:00Z", last_edited_time: "2026-12-02T00:00:00Z", properties: { Name: { type: "title", title: [{ plain_text: "The " }, { plain_text: "plan" }] } } })],
  ["POST", "/v1/search", () => Response.json({ results: [{ object: "page", id: "p1", url: "https://notion.so/p1", parent: { type: "workspace", workspace: true }, archived: false, created_time: "2026-12-01T00:00:00Z", last_edited_time: "2026-12-02T00:00:00Z", properties: { Name: { type: "title", title: [{ plain_text: "The " }, { plain_text: "plan" }] } } }, { object: "database", id: "d1", title: [{ plain_text: "Tasks" }], url: "https://notion.so/d1", last_edited_time: "2026-12-02T00:00:00Z" }], next_cursor: "c2" })],
  ["GET", "/v1/databases/d1", () => Response.json({ id: "d1", title: [{ plain_text: "Tasks" }], url: "https://notion.so/d1", properties: { Name: { type: "title", title: {} }, Stage: { type: "select", select: { options: [{ name: "New" }, { name: "Won" }] } } } })],
  ["POST", "/v1/databases", () => Response.json({ id: "d2", url: "https://notion.so/d2" })],
  ["POST", "/v1/comments", () => Response.json({ object: "comment", id: "c1" })],
  ["GET", "/v1/users", () => Response.json({ results: [{ object: "user", id: "u1", type: "person", name: "Ada", person: { email: "ada@example.com" } }], next_cursor: null })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-notion-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Notion on ${startFake().url}`);
