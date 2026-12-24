// A fake of the Snowflake SQL API on kit/fake-http.ts, answering as docs.snowflake.com/en/developer-guide/sql-api says:
// POST /api/v2/statements (with requestId and retry), GET .../<handle> (status and partitions). Snowflake has no
// server to run in Docker. Run alone: bun fake/server.ts (prints the connection to bind)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const TOKEN = "fake-snowflake-token";
const META = {
  numRows: 3, format: "jsonv2", partitionInfo: [{ rowCount: 2 }, { rowCount: 1 }],
  rowType: [
    { name: "ID", type: "fixed", scale: 0 }, { name: "PRICE", type: "fixed", scale: 2 }, { name: "RATE", type: "real" }, { name: "OK", type: "boolean" },
    { name: "DAY", type: "date" }, { name: "AT", type: "timestamp_ntz", scale: 9 }, { name: "ATZ", type: "timestamp_tz", scale: 9 },
    { name: "CLOCK", type: "time", scale: 9 }, { name: "DOC", type: "variant" }, { name: "NAME", type: "text" },
  ],
};
const row = (id: string, name: string | null) =>
  [id, "12.50", "0.5", "true", "18262", "1767323045.123000000", "1616173619.000000000 1500", "82919.000000000", '{"a":[1]}', name];

export function startFakeSnowflake() {
  const ran = new Map<string, string>(); // requestId -> handle: a repeated one does not run again
  let runs = 0;
  let polls = 0;
  const http = startFakeHttp((req: Recorded) => {
    const auth = req.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${TOKEN}` && !auth.startsWith("Bearer ey")) return Response.json({ code: "390303", message: "Invalid OAuth access token." }, { status: 401 });
    const handle = /^\/api\/v2\/statements\/([^/]+)$/.exec(req.path)?.[1];
    const partition = req.query.get("partition");
    if (handle && partition) return Response.json({ data: [row("9007199254740993", null)] });
    if (handle) return handle.startsWith("never") || ++polls < 3 ? running(handle) : rows(handle);
    const sql = String(req.body.statement);
    if (/slow/.test(sql)) return ((polls = 0), running("slow-1"));
    if (/never/.test(sql)) return running("never-1");
    if (/nope/.test(sql)) return refused("002003", "42S02", "SQL compilation error: Object 'NOPE' does not exist or not authorized.");
    if (/secret/.test(sql)) return refused("003001", "42501", "SQL access control error: Insufficient privileges");
    if (/selec /.test(sql)) return refused("001003", "42000", "SQL compilation error: syntax error");
    if (/^select/i.test(sql)) return rows("q-1");
    const id = req.query.get("requestId")!;
    if (!(req.query.get("retry") === "true" && ran.has(id))) ran.set(id, `w-${++runs}`);
    return Response.json({ code: "090001", statementHandle: ran.get(id), resultSetMetaData: { rowType: [], partitionInfo: [] }, data: [], stats: { numRowsInserted: 1, numRowsUpdated: 2, numRowsDeleted: 0 } });
  });
  const running = (handle: string) => Response.json({ code: "333334", message: "in progress", statementHandle: handle }, { status: 202 });
  const rows = (handle: string) => Response.json({ code: "090001", statementHandle: handle, resultSetMetaData: META, data: [row("1", "Ada"), row("2", "Bob")] });
  const refused = (code: string, sqlState: string, message: string) => Response.json({ code, sqlState, message }, { status: 422 });
  return { ...http, runs: () => runs };
}

if (import.meta.main) {
  const fake = startFakeSnowflake();
  console.log(`fake Snowflake: apiBase ${fake.url}  account acme-main  token ${TOKEN}`);
}
