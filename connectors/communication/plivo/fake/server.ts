// A fake Plivo on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the plivo connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ api_id: "x", error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/Account/fake-plivo-authid/Message/", () => Response.json({ api_id: "x", message: "message(s) queued", message_uuid: ["db3ce55a"] }, { status: 202 })],
  ["GET", "/v1/Account/fake-plivo-authid/Message/db3ce55a/", () => Response.json({ message_uuid: "db3ce55a", message_state: "delivered", error_code: "000", to_number: "5511999990000", units: 1, total_amount: "0.00140" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1wbGl2by1hdXRoaWQ6ZmFrZS1wbGl2by1hdXRodG9rZW4=";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Plivo on ${startFake().url}`);
