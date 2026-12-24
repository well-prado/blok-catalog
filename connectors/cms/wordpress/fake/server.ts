// A fake WordPress on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the wordpress connection's siteUrl)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const POST = { id: 12, status: "publish", slug: "hello", link: "https://blog.example.com/hello/", date_gmt: "2026-12-01T00:00:00", title: { rendered: "Hello" }, excerpt: { rendered: "<p>Hi</p>" } };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: "rest_refused", message, data: { status } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/wp-json/wp/v2/posts", () => Response.json(POST, { status: 201 })],
  ["POST", "/wp-json/wp/v2/posts/12", () => Response.json(POST)],
  ["GET", "/wp-json/wp/v2/posts", () => Response.json([POST], { headers: { "x-wp-total": "1", "x-wp-totalpages": "1" } })],
  ["POST", "/wp-json/wp/v2/media", (req) =>
    /^multipart\/form-data/.test(req.headers.get("content-type") ?? "") && / name="file"; filename="[^"]+"/.test(req.body)
      ? Response.json({ id: 30, source_url: "https://blog.example.com/a.png" }, { status: 201 })
      : Response.json(refusal(400, "Invalid Content-Disposition supplied."), { status: 400 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === `Basic ${btoa("fake-wordpress-user:fake-wordpress-apppassword")}`;

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake WordPress on ${startFake().url}`);
