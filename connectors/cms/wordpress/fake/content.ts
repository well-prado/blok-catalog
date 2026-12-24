// A fake WordPress on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/content.ts   (prints its URL; bind it as the wordpress connection's siteUrl)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: "rest_refused", message, data: { status } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/wp-json/wp/v2/posts/4", () => Response.json({ id: 4, title: { raw: "Hi" }, content: { raw: "<p>Hi</p>" }, excerpt: { raw: "" }, slug: "hi", link: "https://blog/hi", status: "publish", date_gmt: "2026-12-01T00:00:00", categories: [1], tags: [], featured_media: 0, meta: {} })],
  ["DELETE", "/wp-json/wp/v2/pages/4", () => Response.json({ id: 4, status: "trash" })],
  ["POST", "/wp-json/wp/v2/tags", () => Response.json({ id: 8, name: "news" }, { status: 201 })],
  ["GET", "/wp-json/wp/v2/categories", () => Response.json([{ id: 1, name: "Blog", slug: "blog", count: 3, parent: 0 }], { headers: { "x-wp-total": "11", "x-wp-totalpages": "2" } })],
  ["GET", "/wp-json/wp/v2/comments", () => Response.json([{ id: 2, post: 4, author_name: "Bia", content: { rendered: "<p>Nice</p>" }, status: "hold", date_gmt: "2026-12-01T00:00:00", link: "https://blog/hi#c2" }], { headers: { "x-wp-total": "11", "x-wp-totalpages": "2" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS13b3JkcHJlc3MtdXNlcjpmYWtlLXdvcmRwcmVzcy1hcHBwYXNzd29yZA==";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake WordPress on ${startFake().url}`);
