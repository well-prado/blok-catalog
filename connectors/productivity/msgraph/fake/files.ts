// A fake Microsoft Graph on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/files.ts   (prints its URL; bind it as the msgraph connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const FILE = { id: "f1", name: "a.txt", size: 2, webUrl: "https://files/a.txt", lastModifiedDateTime: "2026-12-01T00:00:00Z", file: { mimeType: "text/plain" } };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: "fake", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v1.0/users/ana%40contoso.com/mailFolders/inbox/messages", (req) => Response.json({ value: [{ id: "m1", subject: "Hi", from: { emailAddress: { address: "bob@example.com" } }, receivedDateTime: "2026-12-01T00:00:00Z", bodyPreview: "Hello", isRead: false, hasAttachments: true }], "@odata.nextLink": req.query.has("$skip") ? undefined : "https://graph.microsoft.com/v1.0/users/ana%40contoso.com/mailFolders/inbox/messages?$skip=25" })],
  ["GET", "/v1.0/me/messages/m1", () => Response.json({ id: "m1", subject: "Hi", from: { emailAddress: { address: "bob@example.com" } }, toRecipients: [{ emailAddress: { address: "ana@contoso.com" } }], receivedDateTime: "2026-12-01T00:00:00Z", body: { contentType: "html", content: "<p>Hi</p>" }, hasAttachments: true })],
  ["GET", "/v1.0/me/messages/m1/attachments", () => Response.json({ value: [{ id: "a1", name: "a.txt", contentType: "text/plain", size: 2 }] })],
  ["GET", "/v1.0/me/messages/m1/attachments/a1", () => Response.json({ id: "a1", contentBytes: "aGk=" })],
  ["GET", "/v1.0/me/drive/root:/Relatórios 2026:/children", () => Response.json({ value: [FILE] })],
  ["GET", "/v1.0/sites/site1/drive/root/children", () => Response.json({ value: [{ ...FILE, file: undefined, folder: {} }] })],
  ["GET", "/v1.0/drives/d1/root:/docs/a.txt:/content", () => new Response("hi", { headers: { "content-type": "text/plain" } })],
  ["PUT", "/v1.0/me/drive/root:/docs/a.txt:/content", () => Response.json(FILE)],
  ["GET", "/v1.0/me/drive/root:/crm.xlsx:/workbook/worksheets/Leads/*", () => Response.json({ address: "Leads!A1:B2", values: [["email", "score"], ["ana@example.com", 9]] })],
  ["POST", "/v1.0/me/drive/root:/crm.xlsx:/workbook/tables/Leads/rows", () => Response.json({ index: 3, values: [["bob@example.com", 5]] })],
  ["GET", "/v1.0/sites/site1/lists/Tickets/items", () => Response.json({ value: [{ id: "1", webUrl: "https://sp/1", fields: { Title: "Broken" } }] })],
  ["POST", "/v1.0/sites/site1/lists/Tickets/items", () => Response.json({ id: "2", webUrl: "https://sp/2" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-msgraph-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Microsoft Graph on ${startFake().url}`);
