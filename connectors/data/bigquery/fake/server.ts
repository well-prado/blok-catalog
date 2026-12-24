// A fake BigQuery on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/bigquery/v2/projects/fake-bigquery-projectid/queries", () => Response.json({ jobComplete: true, totalRows: "1", totalBytesProcessed: "64", schema: { fields: [{ name: "name", type: "STRING" }, { name: "n", type: "INTEGER" }, { name: "ok", type: "BOOLEAN" }, { name: "tags", type: "STRING", mode: "REPEATED" }, { name: "at", type: "RECORD", fields: [{ name: "x", type: "FLOAT" }] }] }, rows: [{ f: [{ v: "Ada" }, { v: "3" }, { v: "true" }, { v: [{ v: "a" }] }, { v: { f: [{ v: "1.5" }] } }] }] })],
  ["POST", "/bigquery/v2/projects/fake-bigquery-projectid/datasets/d/tables/t/insertAll", () => Response.json({ insertErrors: [{ index: 1, errors: [{ reason: "invalid", message: "no such field: nope." }] }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-bigquery-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake BigQuery on ${startFake().url}`);
