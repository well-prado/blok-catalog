// A fake Freshworks CRM on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the freshworks-crm connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: { code: status, message: [message] } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/contacts/upsert", () => Response.json({ contact: { id: 16000000001, first_name: "Jane", last_name: "Doe", display_name: "Jane Doe", email: "jane@example.com", mobile_number: "+1 555 0100", work_number: null, job_title: "CTO", lead_score: 96, updated_at: "2026-01-01T00:00:00Z", custom_field: { cf_plan: "pro" } } }, { status: 201 })],
  ["GET", "/api/contacts/16000000001", () => Response.json({ contact: { id: 16000000001, first_name: "Jane", last_name: "Doe", display_name: "Jane Doe", email: "jane@example.com", mobile_number: "+1 555 0100", work_number: null, job_title: "CTO", lead_score: 96, updated_at: "2026-01-01T00:00:00Z", custom_field: { cf_plan: "pro" } } })],
  ["GET", "/api/search", () => Response.json([{ id: "1", type: "contact", name: "Jane Doe", email: "jane@example.com", avatar: null }])],
  ["POST", "/api/sales_accounts/upsert", () => Response.json({ sales_account: { id: 3, name: "Acme" } })],
  ["POST", "/api/deals", () => Response.json({ deal: { id: 7, name: "Renewal", amount: "23456.0", expected_close: "2026-02-01", closed_date: null, probability: 50, updated_at: "2026-01-01T00:00:00Z", custom_field: {} } })],
  ["PUT", "/api/deals/7", () => Response.json({ deal: { id: 7, name: "Renewal", amount: "23456.0", expected_close: "2026-02-01", closed_date: null, probability: 50, updated_at: "2026-01-01T00:00:00Z", custom_field: {} } })],
  ["GET", "/api/deals/7", () => Response.json({ deal: { id: 7, name: "Renewal", amount: "23456.0", expected_close: "2026-02-01", closed_date: null, probability: 50, updated_at: "2026-01-01T00:00:00Z", custom_field: {} } })],
  ["POST", "/api/notes", () => Response.json({ note: { id: 3, description: "Called" } })],
  ["POST", "/api/tasks", () => Response.json({ task: { id: 1, status: 0, title: "Call" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Token token=fake-freshworks-crm-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Freshworks CRM on ${startFake().url}`);
