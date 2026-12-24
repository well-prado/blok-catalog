// A fake Box on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the box connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const FILE = { id: "f1", type: "file", name: "a.txt", size: 2, modified_at: "2026-01-01T00:00:00Z" };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ type: "error", status, code: "fake", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/2.0/files/content", () => Response.json({ total_count: 1, entries: [FILE] }, { status: 201 })],
  ["GET", "/2.0/files/f1/content", () => new Response("oi")],
  ["GET", "/2.0/folders/0/items", () => Response.json({ entries: [{ id: "d1", type: "folder", name: "Docs" }, FILE], limit: 100, next_marker: "m2" })],
  ["GET", "/2.0/search", () => Response.json({ total_count: 1, entries: [FILE] })],
  ["PUT", "/2.0/files/f1", () => Response.json({ id: "f1", type: "file", shared_link: { url: "https://app.box.com/s/x", download_url: "https://app.box.com/shared/static/x.txt" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-box-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Box on ${startFake().url}`);
