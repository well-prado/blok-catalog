// A fake GitLab on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/project.ts   (prints its URL; bind it as the gitlab connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api/v4/projects/acme%2Fapp/issues/3", () => Response.json({ iid: 3, title: "Bug", description: null, state: "opened", labels: ["bug"], assignees: [{ username: "ada" }], author: { username: "bob" }, due_date: null, web_url: "https://gitlab.com/x/3", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" })],
  ["GET", "/api/v4/projects/acme%2Fapp/issues", () => Response.json([{ iid: 3, title: "Bug", description: null, state: "opened", labels: ["bug"], assignees: [{ username: "ada" }], author: { username: "bob" }, due_date: null, web_url: "https://gitlab.com/x/3", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" }], { headers: { "x-next-page": "2" } })],
  ["PUT", "/api/v4/projects/acme%2Fapp/issues/3", () => Response.json({ iid: 3, title: "Bug", description: null, state: "opened", labels: ["bug"], assignees: [{ username: "ada" }], author: { username: "bob" }, due_date: null, web_url: "https://gitlab.com/x/3", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" })],
  ["POST", "/api/v4/projects/acme%2Fapp/merge_requests", () => Response.json({ iid: 5, title: "Fix", state: "opened", draft: false, source_branch: "fix", target_branch: "main", author: { username: "ada" }, web_url: "https://gitlab.com/x/mr/5", updated_at: "2026-12-02T00:00:00Z" })],
  ["GET", "/api/v4/projects/acme%2Fapp/merge_requests", () => Response.json([{ iid: 5, title: "Fix", state: "opened", draft: false, source_branch: "fix", target_branch: "main", author: { username: "ada" }, web_url: "https://gitlab.com/x/mr/5", updated_at: "2026-12-02T00:00:00Z" }], { headers: { "x-next-page": "2" } })],
  ["GET", "/api/v4/projects/acme%2Fapp/repository/files/docs%2Fa.md", () => Response.json({ content: "SGk=", size: 2, last_commit_id: "abc" })],
  ["POST", "/api/v4/projects/acme%2Fapp/repository/commits", () => Response.json({ id: "abc", web_url: "https://gitlab.com/x/c/abc" })],
  ["POST", "/api/v4/projects/acme%2Fapp/releases", () => Response.json({ tag_name: "v1", _links: { self: "https://gitlab.com/x/r/v1" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("private-token") === "fake-gitlab-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake GitLab on ${startFake().url}`);
