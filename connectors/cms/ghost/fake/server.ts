// A fake Ghost on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the ghost connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

import { createHmac } from "node:crypto";

// The token is right when the key's secret (00ff) signed it for /admin/.
const signed = (header: string) => {
  const [head, body, signature] = header.replace("Ghost ", "").split(".");
  const right = createHmac("sha256", Buffer.from("00ff", "hex")).update(`${head}.${body}`).digest("base64url");
  return signature === right && JSON.parse(atob(body!)).aud === "/admin/" && JSON.parse(atob(head!)).kid === "fake";
};

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ message, context: null, type: "FakeError" }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/ghost/api/admin/posts/", () => Response.json({ posts: [{ id: "p1", title: "Hello", slug: "hello", status: "draft", url: "https://blog.example.com/p/1/", published_at: null }] }, { status: 201 })],
  ["GET", "/ghost/api/admin/posts/", () => Response.json({ posts: [{ id: "p1", title: "Hello", slug: "hello", status: "draft", url: "https://blog.example.com/p/1/", published_at: null }], meta: { pagination: { page: 1, limit: 15, pages: 1, total: 1, next: null, prev: null } } })],
  ["POST", "/ghost/api/admin/members/", () => Response.json({ members: [{ id: "u1", email: "ada@example.com" }] }, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => signed(req.headers.get("authorization") ?? "");

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Ghost on ${startFake().url}`);
