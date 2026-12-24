// A fake Dropbox on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/webhook.ts   (prints its URL; bind it as the dropbox connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error_summary: message, error: { ".tag": "other" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/2/files/list_folder/continue", () => Response.json({ entries: [{ ".tag": "file", name: "a.pdf", path_display: "/a.pdf", id: "id:1", size: 9, server_modified: "2026-12-01T00:00:00Z" }], cursor: "B", has_more: false })],
  ["POST", "/2/files/list_folder/get_latest_cursor", () => Response.json({ cursor: "A" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-dropbox-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Dropbox on ${startFake().url}`);
