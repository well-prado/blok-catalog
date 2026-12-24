// A fake Invoice Ninja on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the invoiceninja connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, errors: {} });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v1/clients", () => Response.json({ data: { id: "c1", name: "Acme", number: "0001" } })],
  ["POST", "/api/v1/invoices", () => Response.json({ data: { id: "k1", number: "0001", client_id: "c1", status_id: "2", amount: 100.5, balance: 100.5, date: "2026-01-01", due_date: "", invitations: [{ id: "i1", link: "https://invoicing.co/client/invoice/x" }] } })],
  ["GET", "/api/v1/invoices", () => Response.json({ data: [{ id: "k1", number: "0001", client_id: "c1", status_id: "2", amount: 100.5, balance: 100.5, date: "2026-01-01", due_date: "", invitations: [{ id: "i1", link: "https://invoicing.co/client/invoice/x" }] }], meta: { pagination: { total: 1, count: 1, per_page: 20, current_page: 1, total_pages: 1 } } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-token") === "fake-invoice-ninja-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Invoice Ninja on ${startFake().url}`);
