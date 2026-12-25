// A fake InfluxDB on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the influxdb connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: "invalid", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v2/write", () => new Response(null, { status: 204 })],
  ["GET", "/query", () => Response.json({ results: [{ statement_id: 0, series: [{ name: "cpu", tags: { host: "a" }, columns: ["time", "mean"], values: [["2026-01-01T00:00:00Z", 1.5]] }] }] })],
  ["POST", "/api/v3/query_sql", () => Response.json([{ host: "a", time: "2026-01-01T00:00:00", value: 1.5 }])],
  ["POST", "/api/v2/query", () => new Response("#datatype,string,long,dateTime:RFC3339,double,long,string,boolean\r\n,result,table,_time,_value,n,host,up\r\n,_result,0,2026-01-01T00:00:00Z,1.5,2,\"a, \"\"b\"\"\",true\r\n\r\n#datatype,string,long,string\r\n,result,table,city\r\n,_result,1,\r\n\r\n")],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Token fake-influxdb-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake InfluxDB on ${startFake().url}`);
