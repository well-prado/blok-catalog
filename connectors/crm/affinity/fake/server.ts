// A fake Affinity on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the affinity connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ([message]);

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/persons", () => Response.json({ persons: [{ id: 38706, type: 0, first_name: "Ada", last_name: "Lovelace", primary_email: "ada@example.com", emails: ["ada@example.com"] }], next_page_token: null })],
  ["POST", "/persons", () => Response.json({ id: 38706, type: 0, first_name: "Ada", last_name: "Lovelace", primary_email: "ada@example.com", emails: ["ada@example.com"] })],
  ["POST", "/notes", () => Response.json({ id: 22985, content: "Lunch", type: 0 })],
  ["POST", "/lists/450/list-entries", () => Response.json({ id: 56517, list_id: 450, entity_id: 38706 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic OmZha2UtYWZmaW5pdHktYXBpa2V5";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Affinity on ${startFake().url}`);
