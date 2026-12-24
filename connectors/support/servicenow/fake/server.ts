// A fake ServiceNow on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the servicenow connection's instanceUrl)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { message, detail: null }, status: "failure" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/now/table/incident", () => Response.json({ result: { sys_id: "9d38", number: "INC0010001" } })],
  ["PATCH", "/api/now/table/incident/9d38", () => Response.json({ result: { sys_id: "9d38" } })],
  ["GET", "/api/now/table/incident", () => Response.json({ result: [{ number: "INC0010001" }] }, { headers: { "x-total-count": "8" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === `Basic ${btoa("fake-servicenow-user:fake-servicenow-password")}`;

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake ServiceNow on ${startFake().url}`);
