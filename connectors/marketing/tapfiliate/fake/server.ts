// A fake Tapfiliate on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the tapfiliate connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ message }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/conversions/", () => Response.json({ id: 1, external_id: "o1", amount: 100, commissions: [{ id: 1, amount: 10, approved: true }], affiliate: { id: "ada1", firstname: "Ada", lastname: "L" } })],
  ["POST", "/customers/", () => Response.json({ id: "cu_1", customer_id: "u1", status: "new", affiliate: { id: "ada1" } })],
  ["GET", "/affiliates/", () => Response.json([{ id: "ada1", firstname: "Ada", lastname: "L", email: "ada@example.com", created_at: "2026-01-01T00:00:00Z" }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-tapfiliate-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Tapfiliate on ${startFake().url}`);
