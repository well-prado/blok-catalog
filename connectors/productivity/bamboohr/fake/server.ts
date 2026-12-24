// A fake BambooHR on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the bamboohr connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api/v1/employees/directory", () => Response.json({ fields: [], employees: [{ id: "4", displayName: "Ada Lovelace", jobTitle: "Engineer", department: null, workEmail: "ada@example.com" }] })],
  ["POST", "/api/v1/employees", () => Response.json({ id: "9" }, { status: 201 })],
  ["GET", "/api/v1/time_off/requests", () => Response.json([{ id: "1", employeeId: "4", name: "Ada Lovelace", start: "2026-01-05", end: "2026-01-06", type: { id: "78", name: "Vacation" }, status: { status: "approved" }, amount: { unit: "days", amount: "2" } }])],
  ["PUT", "/api/v1/employees/4/time_off/request", () => Response.json({ id: 1348 }, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1iYW1ib29oci1hcGlrZXk6eA==";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake BambooHR on ${startFake().url}`);
