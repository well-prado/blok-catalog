// A fake Google Drive on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/manage.ts   (prints its URL; bind it as the drive connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/drive/v3/files/f1", () => Response.json({ id: "f1", name: "a.pdf", mimeType: "application/pdf", size: "3", modifiedTime: "2026-12-01T00:00:00Z", parents: ["p1"], webViewLink: "https://drive/f1", trashed: false })],
  ["POST", "/drive/v3/files", () => Response.json({ id: "d1", webViewLink: "https://drive/d1" })],
  ["GET", "/drive/v3/files", () => Response.json({ files: [{ id: "d0", webViewLink: "https://drive/d0" }] })],
  ["POST", "/drive/v3/files/f0/copy", () => Response.json({ id: "f1", name: "a.pdf", mimeType: "application/pdf", size: "3", modifiedTime: "2026-12-01T00:00:00Z", parents: ["p1"], webViewLink: "https://drive/f1", trashed: false })],
  ["PATCH", "/drive/v3/files/f1", () => Response.json({ id: "f1", name: "a.pdf", mimeType: "application/pdf", size: "3", modifiedTime: "2026-12-01T00:00:00Z", parents: ["p1"], webViewLink: "https://drive/f1", trashed: false })],
  ["PATCH", "/drive/v3/files/f2", () => Response.json({ trashed: true })],
  ["POST", "/drive/v3/files/f1/permissions", () => Response.json({ id: "perm1" })],
  ["GET", "/drive/v3/changes", () => Response.json({ newStartPageToken: "9", changes: [{ fileId: "f1", removed: false, file: { id: "f1", name: "a.pdf", mimeType: "application/pdf", size: "3", modifiedTime: "2026-12-01T00:00:00Z", parents: ["p1"], webViewLink: "https://drive/f1", trashed: false } }, { fileId: "f8", removed: true }] })],
  ["GET", "/drive/v3/changes/startPageToken", () => Response.json({ startPageToken: "5" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-drive-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Google Drive on ${startFake().url}`);
