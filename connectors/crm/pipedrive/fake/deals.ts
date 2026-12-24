// A fake Pipedrive on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/deals.ts   (prints its URL; bind it as the pipedrive connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ success: false, error: message, errorCode: status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api/v2/itemSearch", () => Response.json({ success: true, data: { items: [{ result_score: 1, item: { id: 1, type: "person", name: "Ana" } }] }, additional_data: { next_cursor: null } })],
  ["GET", "/api/v2/deals", () => Response.json({ success: true, data: [{ id: 7, title: "Site", status: "open", value: 5000, currency: "BRL", person_id: 1, org_id: null, pipeline_id: 1, stage_id: 2, owner_id: 9, add_time: "2026-12-01T00:00:00Z", custom_fields: {} }], additional_data: { next_cursor: "abc" } })],
  ["GET", "/api/v2/deals/7", () => Response.json({ success: true, data: { id: 7, title: "Site", status: "open", value: 5000, currency: "BRL", person_id: 1, org_id: null, pipeline_id: 1, stage_id: 2, owner_id: 9, add_time: "2026-12-01T00:00:00Z", custom_fields: {} } })],
  ["PATCH", "/api/v2/deals/7", () => Response.json({ success: true, data: { id: 7, title: "Site", status: "open", value: 5000, currency: "BRL", person_id: 1, org_id: null, pipeline_id: 1, stage_id: 2, owner_id: 9, add_time: "2026-12-01T00:00:00Z", custom_fields: {} } })],
  ["POST", "/api/v2/organizations", () => Response.json({ success: true, data: { id: 5, name: "Blok" } })],
  ["POST", "/api/v2/activities", () => Response.json({ success: true, data: { id: 3, subject: "Call Ana", type: "call", done: false, due_date: "2027-01-10", due_time: "15:00:00", deal_id: 7, person_id: 1, owner_id: 9 } })],
  ["PATCH", "/api/v2/activities/3", () => Response.json({ success: true, data: { id: 3, subject: "Call Ana", type: "call", done: false, due_date: "2027-01-10", due_time: "15:00:00", deal_id: 7, person_id: 1, owner_id: 9 } })],
  ["GET", "/api/v2/activities", () => Response.json({ success: true, data: [{ id: 3, subject: "Call Ana", type: "call", done: false, due_date: "2027-01-10", due_time: "15:00:00", deal_id: 7, person_id: 1, owner_id: 9 }], additional_data: { next_cursor: null } })],
  ["POST", "/api/v1/notes", () => Response.json({ success: true, data: { id: 11 } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-token") === "fake-pipedrive-apitoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Pipedrive on ${startFake().url}`);
