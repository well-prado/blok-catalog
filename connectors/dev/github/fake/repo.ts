// A fake GitHub on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/repo.ts   (prints its URL; bind it as the github connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, documentation_url: "https://docs.github.com/rest", status: String(status) });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/repos/ada/shop/issues/7", () => Response.json({ number: 7, title: "It breaks", state: "open", body: "Steps", user: { login: "ada" }, labels: [{ name: "bug" }], assignees: [{ login: "bob" }], comments: 2, html_url: "https://github.com/ada/shop/issues/7", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", closed_at: null })],
  ["GET", "/repos/ada/shop/issues", () => Response.json([{ number: 7, title: "It breaks", state: "open", body: "Steps", user: { login: "ada" }, labels: [{ name: "bug" }], assignees: [{ login: "bob" }], comments: 2, html_url: "https://github.com/ada/shop/issues/7", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", closed_at: null }, { ...{ number: 7, title: "It breaks", state: "open", body: "Steps", user: { login: "ada" }, labels: [{ name: "bug" }], assignees: [{ login: "bob" }], comments: 2, html_url: "https://github.com/ada/shop/issues/7", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", closed_at: null }, number: 8, pull_request: { url: "x" } }], { headers: { link: '<https://api.github.com/x?page=2>; rel="next"' } })],
  ["PATCH", "/repos/ada/shop/issues/7", () => Response.json({ number: 7, title: "It breaks", state: "open", body: "Steps", user: { login: "ada" }, labels: [{ name: "bug" }], assignees: [{ login: "bob" }], comments: 2, html_url: "https://github.com/ada/shop/issues/7", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", closed_at: null })],
  ["GET", "/search/issues", () => Response.json({ total_count: 1, incomplete_results: false, items: [{ number: 7, title: "It breaks", state: "open", body: "Steps", user: { login: "ada" }, labels: [{ name: "bug" }], assignees: [{ login: "bob" }], comments: 2, html_url: "https://github.com/ada/shop/issues/7", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", closed_at: null }] })],
  ["GET", "/repos/ada/shop/contents/docs/a%20b.md", () => Response.json({ type: "file", path: "docs/a b.md", sha: "s1", size: 5, encoding: "base64", content: "b2zD\nqQ==\n", html_url: "https://github.com/x" })],
  ["GET", "/repos/ada/shop/contents/a.txt", () => Response.json({ type: "file", sha: "old" })],
  ["PUT", "/repos/ada/shop/contents/a.txt", () => Response.json({ content: { sha: "new" }, commit: { sha: "c1" } })],
  ["GET", "/repos/ada/shop/contents/b.txt", () => Response.json({ type: "file", sha: "old" })],
  ["DELETE", "/repos/ada/shop/contents/b.txt", () => Response.json({ content: null, commit: { sha: "c2" } })],
  ["GET", "/repos/ada/shop/pulls", () => Response.json([{ number: 9, title: "Fix it", state: "open", draft: false, merged_at: null, body: "Why", user: { login: "ada" }, head: { ref: "fix", sha: "abc" }, base: { ref: "main" }, html_url: "https://github.com/ada/shop/pull/9", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" }])],
  ["POST", "/repos/ada/shop/pulls", () => Response.json({ number: 9, title: "Fix it", state: "open", draft: false, merged_at: null, body: "Why", user: { login: "ada" }, head: { ref: "fix", sha: "abc" }, base: { ref: "main" }, html_url: "https://github.com/ada/shop/pull/9", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" })],
  ["GET", "/repos/ada/shop/commits", () => Response.json([{ sha: "abc", html_url: "https://github.com/c", author: null, commit: { message: "Fix", author: { name: "Ada", date: "2026-12-01T00:00:00Z" } } }])],
  ["GET", "/repos/ada/shop/releases", () => Response.json([{ id: 5, tag_name: "v1", name: "One", body: "Notes", draft: false, prerelease: false, html_url: "https://github.com/ada/shop/releases/tag/v1", published_at: "2026-12-01T00:00:00Z", assets: [{ name: "a.zip", size: 3, browser_download_url: "https://github.com/a.zip" }] }])],
  ["POST", "/repos/ada/shop/releases", () => Response.json({ id: 5, tag_name: "v1", name: "One", body: "Notes", draft: false, prerelease: false, html_url: "https://github.com/ada/shop/releases/tag/v1", published_at: "2026-12-01T00:00:00Z", assets: [{ name: "a.zip", size: 3, browser_download_url: "https://github.com/a.zip" }] })],
  ["GET", "/repos/ada/shop", () => Response.json({ full_name: "ada/shop", description: null, private: true, archived: false, default_branch: "main", language: "Rust", topics: ["cli"], stargazers_count: 3, forks_count: 1, open_issues_count: 2, html_url: "https://github.com/ada/shop", pushed_at: "2026-12-01T00:00:00Z" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-github-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake GitHub on ${startFake().url}`);
