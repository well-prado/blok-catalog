// A fake Airtable on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/base.ts   (prints its URL; bind it as the airtable connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { type: "ERROR", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v0/app1/Leads/rec1", () => Response.json({ id: "rec1", createdTime: "2026-12-01T00:00:00Z", fields: { Name: "Ada" } })],
  ["DELETE", "/v0/app1/Leads", () => Response.json({ records: [{ id: "rec1", deleted: true }, { id: "rec2", deleted: true }] })],
  ["GET", "/v0/meta/bases", () => Response.json({ bases: [{ id: "app1", name: "Sales", permissionLevel: "create" }] })],
  ["GET", "/v0/meta/bases/app1/tables", () => Response.json({ tables: [{ id: "tbl1", name: "Leads", fields: [{ id: "fld1", name: "Stage", type: "singleSelect", options: { choices: [{ name: "New" }] } }], views: [{ id: "viw1", name: "All", type: "grid" }] }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-airtable-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Airtable on ${startFake().url}`);
