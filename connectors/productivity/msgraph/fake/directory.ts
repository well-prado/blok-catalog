// A fake Microsoft Graph on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/directory.ts   (prints its URL; bind it as the msgraph connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: "fake", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v1.0/me/todo/lists/tasks/tasks", () => Response.json({ value: [{ id: "t1", title: "Pay", body: { content: "Boleto", contentType: "text" }, status: "notStarted", importance: "high", dueDateTime: { dateTime: "2026-01-10T00:00:00.0000000", timeZone: "UTC" } }] })],
  ["POST", "/v1.0/me/todo/lists/tasks/tasks", () => Response.json({ id: "t1", title: "Pay", body: { content: "Boleto", contentType: "text" }, status: "notStarted", importance: "high", dueDateTime: { dateTime: "2026-01-10T00:00:00.0000000", timeZone: "UTC" } })],
  ["PATCH", "/v1.0/me/todo/lists/tasks/tasks/t1", () => Response.json({ id: "t1", title: "Pay", body: { content: "Boleto", contentType: "text" }, status: "completed", importance: "high", dueDateTime: { dateTime: "2026-01-10T00:00:00.0000000", timeZone: "UTC" } })],
  ["GET", "/v1.0/users", () => Response.json({ value: [{ id: "u1", userPrincipalName: "ada@acme.com", displayName: "Ada Lovelace", mail: null, jobTitle: "Engineer", department: null, accountEnabled: true }] })],
  ["POST", "/v1.0/users", () => Response.json({ id: "u1", userPrincipalName: "ada@acme.com", displayName: "Ada Lovelace", mail: null, jobTitle: "Engineer", department: null, accountEnabled: true })],
  ["PATCH", "/v1.0/users/u1", () => new Response(null, { status: 204 })],
  ["POST", "/v1.0/groups/g1/members/$ref", () => new Response(null, { status: 204 })],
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
