// A fake Gmail on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/mailbox.ts   (prints its URL; bind it as the gmail connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const HEADERS = [{ name: "From", value: "Ana <ana@example.com>" }, { name: "To", value: "me@example.com" }, { name: "Subject", value: "Invoice" }, { name: "Date", value: "Tue, 1 Dec 2026 10:00:00 +0000" }, { name: "Message-ID", value: "<m1@example.com>" }];
const MESSAGE = {
  id: "m1", threadId: "t1", labelIds: ["INBOX", "UNREAD"], snippet: "Hello", internalDate: "1796119200000",
  payload: { mimeType: "multipart/mixed", headers: HEADERS, parts: [
    { mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: "T2zDoQ" } }, { mimeType: "text/html", body: { data: "PHA-T2zDoTwvcD4" } }] },
    { mimeType: "application/pdf", filename: "a.pdf", body: { attachmentId: "att1", size: 3 } },
  ] },
};

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/gmail/v1/users/me/messages/m1", () => Response.json(MESSAGE)],
  ["GET", "/gmail/v1/users/me/messages/m1/attachments/att1", () => Response.json({ size: 3, data: "_-8B" })],
  ["POST", "/gmail/v1/users/me/messages/send", () => Response.json({ id: "s1", threadId: "t1" })],
  ["POST", "/gmail/v1/users/me/drafts", () => Response.json({ id: "d1", message: { id: "m9", threadId: "t9" } })],
  ["POST", "/gmail/v1/users/me/messages/m1/modify", () => Response.json({ id: "m1", threadId: "t1", labelIds: ["INBOX"] })],
  ["GET", "/gmail/v1/users/me/labels", () => Response.json({ labels: [{ id: "INBOX", name: "INBOX", type: "system" }] })],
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
