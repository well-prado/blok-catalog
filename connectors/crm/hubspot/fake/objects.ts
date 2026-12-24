// A fake HubSpot on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/objects.ts   (prints its URL; bind it as the hubspot connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status: "error", message, correlationId: "c", category: "ERROR" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/crm/v3/objects/deals/search", () => Response.json({ total: 1, results: [{ id: "9", properties: { dealname: "Big", amount: "100" }, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", archived: false }], paging: { next: { after: "10" } } })],
  ["GET", "/crm/v3/objects/deals/9", () => Response.json({ ...{ id: "9", properties: { dealname: "Big", amount: "100" }, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", archived: false }, associations: { contacts: { results: [{ id: "42", type: "deal_to_contact" }, { id: "42", type: "deal_to_contact_unlabeled" }] } } })],
  ["GET", "/crm/v4/associations/*/*/labels", () => Response.json({ results: [{ category: "HUBSPOT_DEFINED", typeId: 99, label: "Primary" }, { category: "HUBSPOT_DEFINED", typeId: 16, label: null }] })],
  ["POST", "/crm/v3/objects/tickets", () => Response.json({ id: "9", properties: { dealname: "Big", amount: "100" }, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", archived: false })],
  ["PATCH", "/crm/v3/objects/deals/9", () => Response.json({ id: "9", properties: { dealname: "Big", amount: "100" }, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", archived: false })],
  ["DELETE", "/crm/v3/objects/contacts/42", () => new Response(null, { status: 204 })],
  ["PUT", "/crm/v4/objects/contacts/42/associations/default/companies/7", () => Response.json({ status: "COMPLETE", results: [] })],
  ["POST", "/crm/v3/objects/notes", () => Response.json({ id: "9", properties: { dealname: "Big", amount: "100" }, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", archived: false })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-hubspot-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake HubSpot on ${startFake().url}`);
