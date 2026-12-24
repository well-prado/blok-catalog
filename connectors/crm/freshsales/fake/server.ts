// A fake Freshsales on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the freshsales connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: { code: status, message: [message] } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/contacts/upsert", () => Response.json({ contact: { id: 1, first_name: "Ada", last_name: "Lovelace", email: "ada@example.com", mobile_number: "+5511", job_title: null } })],
  ["POST", "/deals", () => Response.json({ deal: { id: 5, name: "Site", amount: "1000.0" } })],
  ["GET", "/lookup", () => Response.json({ contacts: { contacts: [{ id: 1, first_name: "Ada", last_name: "Lovelace", email: "ada@example.com", mobile_number: "+5511", job_title: null }] } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Token token=fake-freshsales-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Freshsales on ${startFake().url}`);
