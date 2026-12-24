// A fake Mautic on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the mautic connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const CONTACT = { id: 47, points: 10, fields: { all: { id: 47, email: "ada@example.com", firstname: "Ada", lastname: "Lovelace" } } };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ message, code: status, type: null }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/contacts/new", () => Response.json({ contact: CONTACT }, { status: 201 })],
  ["PATCH", "/api/contacts/47/edit", () => Response.json({ contact: CONTACT })],
  ["GET", "/api/contacts", () => Response.json({ total: "1", contacts: { "47": CONTACT } })],
  ["POST", "/api/segments/3/contact/47/add", () => Response.json({ success: true })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1tYXV0aWMtdXNlcm5hbWU6ZmFrZS1tYXV0aWMtcGFzc3dvcmQ=";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Mautic on ${startFake().url}`);
