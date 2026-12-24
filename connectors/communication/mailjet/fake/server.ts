// A fake Mailjet on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the mailjet connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ ErrorIdentifier: "fake", StatusCode: status, ErrorMessage: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v3.1/send", () => Response.json({ Messages: [{ Status: "success", To: [{ Email: "ada@example.com", MessageUUID: "123", MessageID: 456, MessageHref: "https://api.mailjet.com/v3/message/456" }] }] })],
  ["POST", "/v3/REST/contactslist/9/managecontact", () => Response.json({ Count: 1, Data: [{ ContactID: 77, Email: "ada@example.com", Action: "addnoforce" }], Total: 1 }, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1tYWlsamV0LWFwaWtleTpmYWtlLW1haWxqZXQtc2VjcmV0a2V5";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Mailjet on ${startFake().url}`);
