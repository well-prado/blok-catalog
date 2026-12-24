// A fake Google Sheets on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/structure.ts   (prints its URL; bind it as the sheets connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v4/spreadsheets/s1", () => Response.json({ sheets: [{ properties: { sheetId: 0, title: "Leads" } }, { properties: { sheetId: 55, title: "Old" } }] })],
  ["POST", "/v4/spreadsheets/s1:batchUpdate", (req) => Response.json({ replies: (req.body as any).requests.map((x: any) => (x.addSheet ? { addSheet: { properties: { sheetId: 77 } } } : x.duplicateSheet ? { duplicateSheet: { properties: { sheetId: 78 } } } : {})) })],
  ["GET", "/v4/spreadsheets/s1/values/'Leads'!1:1", () => Response.json({ values: [["Name", "Age"]] })],
  ["GET", "/v4/spreadsheets/s1/values/'Leads'!A3:ZZZ", () => Response.json({ values: [["Ada"], [], ["Bob", "40"]] })],
  ["GET", "/v4/spreadsheets/s1/values/'Leads'", () => Response.json({ values: [["Name", "Age"], ["Old", "1"]] })],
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
