// A fake Copper on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the copper connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ success: false, status, message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/people/search", () => Response.json([{ id: 7, name: "Ada Lovelace", title: null, company_name: "Acme", emails: [{ email: "ada@example.com", category: "work" }], phone_numbers: [] }])],
  ["POST", "/people", () => Response.json({ id: 7, name: "Ada Lovelace", title: null, company_name: "Acme", emails: [{ email: "ada@example.com", category: "work" }], phone_numbers: [] })],
  ["PUT", "/leads/upsert", () => Response.json({ id: 8982702, name: "Ada" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-pw-accesstoken") === "fake-copper-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Copper on ${startFake().url}`);
