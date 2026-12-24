// A fake Gmail on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/threads.ts   (prints its URL; bind it as the gmail connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/gmail/v1/users/me/threads/t1", () => Response.json({ id: "t1", messages: [{ id: "m1", internalDate: "1796119200000", labelIds: ["INBOX"], payload: { mimeType: "multipart/mixed", headers: [{ name: "From", value: "ana@example.com" }, { name: "To", value: "me@example.com" }, { name: "Subject", value: "Invoice" }], parts: [{ mimeType: "text/plain", body: { data: "T2zDoQ" } }, { mimeType: "application/pdf", filename: "a.pdf", body: { attachmentId: "att1", size: 3 } }] } }, { id: "m2", internalDate: "1796119201000", payload: { mimeType: "text/html", headers: [], body: { data: "PHN0eWxlPnB7fTwvc3R5bGU-PHA-T2ssIDxiPnRoYW5rczwvYj48L3A-" } } }] })],
  ["GET", "/gmail/v1/users/me/threads", () => Response.json({ threads: [{ id: "t1", snippet: "Hello", historyId: "9" }] })],
  ["POST", "/gmail/v1/users/me/messages/m1/trash", () => Response.json({ id: "m1", labelIds: ["TRASH"] })],
  ["POST", "/gmail/v1/users/me/labels", () => Response.json({ id: "Label_7", name: "Leads" })],
  ["GET", "/gmail/v1/users/me/labels", () => Response.json({ labels: [{ id: "Label_3", name: "leads" }] })],
  ["POST", "/gmail/v1/users/me/drafts/send", () => Response.json({ id: "m9", threadId: "t9" })],
  ["GET", "/gmail/v1/users/me/history", (req) => Response.json(req.query.get("pageToken") ? { historyId: "120", history: [{ messagesAdded: [{ message: { id: "m2", threadId: "t2", labelIds: ["INBOX"] } }, { message: { id: "m3", threadId: "t3", labelIds: ["SENT"] } }] }] } : { historyId: "120", nextPageToken: "p2", history: [{ messagesAdded: [{ message: { id: "m1", threadId: "t1", labelIds: ["INBOX"] } }] }] })],
  ["GET", "/gmail/v1/users/me/profile", () => Response.json({ emailAddress: "me@example.com", historyId: "90" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-gmail-accesstoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Gmail on ${startFake().url}`);
