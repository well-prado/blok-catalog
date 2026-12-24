// A fake QuickBooks Online on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the quickbooks connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ Fault: { Error: [{ Message: message, code: "0" }], type: "FakeFault" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v3/company/fake-quickbooks-realmid/customer", () => Response.json({ Customer: { Id: "67", DisplayName: "Ada" }, time: "2026-12-01T00:00:00Z" })],
  ["POST", "/v3/company/fake-quickbooks-realmid/invoice", () => Response.json({ Invoice: { Id: "130", DocNumber: "1037", TotalAmt: 19.9, Balance: 19.9 } })],
  ["GET", "/v3/company/fake-quickbooks-realmid/query", () => Response.json({ QueryResponse: { Customer: [{ Id: "67", DisplayName: "Ada" }], startPosition: 1, maxResults: 1 } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-quickbooks-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake QuickBooks Online on ${startFake().url}`);
