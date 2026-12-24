// A fake SeaTable on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the seatable connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error_message: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/api-gateway/api/v2/dtables/u1/rows/", () => Response.json({ rows: [{ _id: "r1", _mtime: "2026-01-01T00:00:00Z", Name: "Ada" }] })],
  ["POST", "/api-gateway/api/v2/dtables/u1/rows/", () => Response.json({ inserted_row_count: 1, row_ids: [{ _id: "r1" }], first_row: { _id: "r1" } })],
  ["PUT", "/api-gateway/api/v2/dtables/u1/rows/", () => Response.json({ success: true })],
  ["POST", "/api-gateway/api/v2/dtables/u1/sql/", () => Response.json({ metadata: [], results: [{ Name: "Ada" }], success: true })],
  ["GET", "/api/v2.1/dtable/app-access-token/", () => Response.json({ app_name: "x", access_token: "base-token", dtable_uuid: "u1", dtable_server: "https://cloud.seatable.io/api-gateway/", workspace_id: 1, use_api_gateway: true, dtable_name: "CRM" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => ["Bearer fake-seatable-apitoken", "Bearer base-token"].includes(req.headers.get("authorization") ?? "");

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake SeaTable on ${startFake().url}`);
