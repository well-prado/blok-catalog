// A fake MailerLite on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the mailerlite connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/subscribers", () => Response.json({ data: { id: "31986843064993537", email: "ada@example.com", status: "active" } })],
  ["GET", "/subscribers/ada@example.com", () => Response.json({ data: { id: "3", email: "ada@example.com", status: "active", fields: { name: "Ada" }, groups: [{ id: "1", name: "News" }] } })],
  ["GET", "/groups", () => Response.json({ data: [{ id: "1", name: "News", active_count: 5 }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-mailerlite-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake MailerLite on ${startFake().url}`);
