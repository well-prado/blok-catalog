// A fake Dropcontact on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the dropcontact connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: true, success: false, reason: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v1/enrich/all", () => Response.json({ error: false, success: true, request_id: "r1", credits_left: 99 })],
  ["GET", "/v1/enrich/all/r1", () => Response.json({ error: false, success: true, credits_left: 98, data: [{ first_name: "Ada", last_name: "Lovelace", company: "Analytical", email: [{ email: "ada@analytical.com", qualification: "nominative@pro" }], custom_fields: { ref: "7" } }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-access-token") === "fake-dropcontact-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Dropcontact on ${startFake().url}`);
