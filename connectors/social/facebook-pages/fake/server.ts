// A fake the Facebook Graph API on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the facebook-pages connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { message, type: "FakeError", fbtrace_id: "A1" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/1010/feed", () => Response.json({ id: "1010_55" })],
  ["POST", "/1010/photos", () => Response.json({ id: "77", post_id: "1010_77" })],
  ["GET", "/1010/posts", () => Response.json({ data: [{ id: "1010_55", message: "Hi", created_time: "2026-12-01T00:00:00+0000" }], paging: { cursors: { after: "c2" }, next: "https://graph.facebook.com/next" } })],
  ["POST", "/1010_55/comments", () => Response.json({ id: "55_9" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-facebook-pages-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake the Facebook Graph API on ${startFake().url}`);
