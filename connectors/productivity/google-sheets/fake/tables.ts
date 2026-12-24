// A fake Google Sheets on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/tables.ts   (prints its URL; bind it as the sheets connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const ROWS = [["email", "plan"], ["ana@example.com", "pro"], ["bob@example.com"]];

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v4/spreadsheets/s1/values/'Leads'", () => Response.json({ range: "Leads!A1:Z100", values: ROWS })],
  ["PUT", "/v4/spreadsheets/s1/values/'Leads'!A3", () => Response.json({ updatedRange: "Leads!A3:B3" })],
  ["POST", "/v4/spreadsheets/s1/values/'Leads'!A1:append", () => Response.json({ updates: { updatedRange: "Leads!A4:B4" } })],
  ["POST", "/v4/spreadsheets/s1/values/Leads!A2:Z:clear", () => Response.json({ spreadsheetId: "s1", clearedRange: "Leads!A2:Z100" })],
  ["GET", "/v4/spreadsheets/s1", () => Response.json({ properties: { title: "CRM" }, spreadsheetUrl: "https://sheets/s1", sheets: [{ properties: { sheetId: 0, title: "Leads", gridProperties: { rowCount: 100, columnCount: 26 } } }] })],
  ["POST", "/v4/spreadsheets", () => Response.json({ spreadsheetId: "s1", spreadsheetUrl: "https://sheets/s1" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-google-sheets-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Google Sheets on ${startFake().url}`);
