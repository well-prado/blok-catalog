// A fake MessageBird on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the messagebird connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ code: 9, description: message, parameter: null }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/messages", () => Response.json({ id: "e8077d80", direction: "mt", recipients: { totalCount: 1, items: [] } }, { status: 201 })],
  ["GET", "/messages/e8077d80", () => Response.json({ id: "e8077d80", reference: null, recipients: { totalCount: 1, items: [{ recipient: 5511999990000, status: "delivered", statusReason: "successfully delivered", statusDatetime: "2026-01-01T00:00:00Z" }] } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "AccessKey fake-messagebird-accesskey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake MessageBird on ${startFake().url}`);
