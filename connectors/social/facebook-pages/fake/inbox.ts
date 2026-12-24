// A fake Facebook on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/inbox.ts   (prints its URL; bind it as the facebook-pages connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { message, type: "FakeError", fbtrace_id: "A1" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/1_2/comments", () => Response.json({ data: [{ id: "c1", message: "Nice", from: { id: "9", name: "Bia" }, created_time: "2026-12-01T00:00:00+0000", comment_count: 0 }], paging: { cursors: { after: "x" } } })],
  ["DELETE", "/1_2", () => Response.json({ success: true })],
  ["POST", "/me/messages", () => Response.json({ recipient_id: "9", message_id: "m1" })],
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

if (import.meta.main) console.log(`fake Facebook on ${startFake().url}`);
