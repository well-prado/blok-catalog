// A fake Gitea on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the gitea connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, url: "https://git.example.com/api/swagger" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v1/repos/live/loja/issues", () => Response.json({ number: 1, title: "Bug", body: "x", state: "open", labels: [{ id: 5, name: "bug" }], assignees: [{ login: "ana" }], user: { login: "live" }, due_date: null, html_url: "https://git.example.com/live/loja/issues/1", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }, { status: 201 })],
  ["GET", "/api/v1/repos/live/loja/issues/1", () => Response.json({ number: 1, title: "Bug", body: "x", state: "open", labels: [{ id: 5, name: "bug" }], assignees: [{ login: "ana" }], user: { login: "live" }, due_date: null, html_url: "https://git.example.com/live/loja/issues/1", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" })],
  ["GET", "/api/v1/repos/live/loja/issues", () => Response.json([{ number: 1, title: "Bug", body: "x", state: "open", labels: [{ id: 5, name: "bug" }], assignees: [{ login: "ana" }], user: { login: "live" }, due_date: null, html_url: "https://git.example.com/live/loja/issues/1", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }], { headers: { "x-total-count": "3" } })],
  ["PATCH", "/api/v1/repos/live/loja/issues/1", () => Response.json({ number: 1, title: "Bug", body: "x", state: "open", labels: [{ id: 5, name: "bug" }], assignees: [{ login: "ana" }], user: { login: "live" }, due_date: null, html_url: "https://git.example.com/live/loja/issues/1", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" })],
  ["PUT", "/api/v1/repos/live/loja/issues/1/labels", () => Response.json([])],
  ["POST", "/api/v1/repos/live/loja/issues/1/comments", () => Response.json({ id: 9, html_url: "https://git.example.com/live/loja/issues/1#issuecomment-9" })],
  ["POST", "/api/v1/repos/live/loja/pulls", () => Response.json({ number: 2, title: "Pix", state: "open", draft: false, merged: false, head: { ref: "pix" }, base: { ref: "main" }, user: { login: "live" }, html_url: "https://git.example.com/live/loja/pulls/2", updated_at: "2026-01-01T00:00:00Z" })],
  ["GET", "/api/v1/repos/live/loja/pulls", () => Response.json([{ number: 2, title: "Pix", state: "open", draft: false, merged: false, head: { ref: "pix" }, base: { ref: "main" }, user: { login: "live" }, html_url: "https://git.example.com/live/loja/pulls/2", updated_at: "2026-01-01T00:00:00Z" }])],
  ["GET", "/api/v1/repos/live/loja/contents/docs/a%20b.md", () => Response.json({ type: "file", content: "T2zDoQ==", size: 4, sha: "abc" })],
  ["POST", "/api/v1/repos/live/loja/contents", () => Response.json({ commit: { sha: "c1", html_url: "https://git.example.com/live/loja/commit/c1" } })],
  ["POST", "/api/v1/repos/live/loja/releases", () => Response.json({ id: 4, html_url: "https://git.example.com/live/loja/releases/tag/v1" })],
  ["POST", "/api/v1/repos/live/loja/actions/workflows/deploy.yml/dispatches", () => new Response(null, { status: 204 })],
  ["GET", "/api/v1/repos/live/loja/labels", () => Response.json([{ id: 5, name: "bug" }, { id: 6, name: "pix" }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "token fake-gitea-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Gitea on ${startFake().url}`);
