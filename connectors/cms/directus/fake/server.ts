// A fake Directus on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the directus connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ message, extensions: { code: "X" } }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/items/articles", () => Response.json({ data: [{ id: 1, title: "Olá" }], meta: { filter_count: 4 } })],
  ["GET", "/items/articles/1", () => Response.json({ data: { id: 1, title: "Olá", views: 3 } })],
  ["POST", "/items/articles", () => Response.json({ data: { id: 1, title: "Olá", views: 3 } })],
  ["PATCH", "/items/articles/1", () => Response.json({ data: { id: 1, title: "Olá", views: 3 } })],
  ["DELETE", "/items/articles/1", () => new Response(null, { status: 204 })],
  ["POST", "/files", () => Response.json({ data: { id: "f1", filename_download: "a.txt", filesize: "2" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-directus-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Directus on ${startFake().url}`);
