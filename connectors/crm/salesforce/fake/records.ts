// A fake Salesforce on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/records.ts   (prints its URL; bind it as the salesforce connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ([{ message, errorCode: "FAKE_REFUSAL" }]);

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/services/data/v62.0/sobjects/Contact/003000000000001AAA", () => Response.json({ attributes: { type: "Contact" }, Id: "003000000000001AAA", Email: "ana@example.com" })],
  ["POST", "/services/data/v62.0/sobjects/Lead", () => Response.json({ id: "00Q000000000001AAA", success: true, errors: [] }, { status: 201 })],
  ["PATCH", "/services/data/v62.0/sobjects/Contact/003000000000001AAA", () => new Response(null, { status: 204 })],
  ["DELETE", "/services/data/v62.0/sobjects/Contact/003000000000001AAA", () => new Response(null, { status: 204 })],
  ["POST", "/services/data/v62.0/parameterizedSearch", () => Response.json({ searchRecords: [{ attributes: { type: "Contact", url: "/x/003000000000001AAA" }, Id: "003000000000001AAA", Name: "Ana" }] })],
  ["GET", "/services/data/v62.0/sobjects/Lead/describe", () => Response.json({ label: "Lead", fields: [{ name: "Status", label: "Status", type: "picklist", createable: true, nillable: false, defaultedOnCreate: true, picklistValues: [{ value: "Open", active: true }], referenceTo: [] }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-salesforce-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Salesforce on ${startFake().url}`);
