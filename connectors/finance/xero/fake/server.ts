// A fake Xero on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the xero connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const INVOICE = { InvoiceID: "2437", InvoiceNumber: "INV-1", Status: "AUTHORISED", Contact: { ContactID: "c1", Name: "Ada" }, CurrencyCode: "BRL", Total: 19.9, AmountDue: 19.9, DueDateString: "2027-01-10T00:00:00" };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ ErrorNumber: 10, Type: "ValidationException", Message: "A validation exception occurred", Elements: [{ ValidationErrors: [{ Message: message }] }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api.xro/2.0/Contacts", () => Response.json({ Contacts: [{ ContactID: "c1", Name: "Ada" }] })],
  ["POST", "/api.xro/2.0/Invoices", () => Response.json({ Invoices: [INVOICE] })],
  ["GET", "/api.xro/2.0/Invoices", () => Response.json({ Invoices: [INVOICE] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-xero-accesstoken" && req.headers.get("xero-tenant-id") === "fake-xero-tenantid";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Xero on ${startFake().url}`);
