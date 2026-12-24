// A fake X on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the x connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ title: "Refused", detail: message, status, type: "about:blank" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/2/tweets", () => Response.json({ data: { id: "1445", text: "BLOK 3 is out" } })],
  ["DELETE", "/2/tweets/1445", () => Response.json({ data: { deleted: true } })],
  ["GET", "/2/tweets/search/recent", () => Response.json({ data: [{ id: "1445", text: "blok", author_id: "7", created_at: "2026-12-01T00:00:00.000Z", public_metrics: { like_count: 3 } }], includes: { users: [{ id: "7", username: "ada" }] }, meta: { result_count: 1, next_token: "n1" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-x-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake X on ${startFake().url}`);
