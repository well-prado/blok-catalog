// A fake Customer.io on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the customer-io connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ meta: { error: message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["PUT", "/api/v1/customers/u1", () => Response.json({})],
  ["POST", "/api/v1/customers/u1/events", () => Response.json({})],
  ["POST", "/v1/send/email", () => Response.json({ delivery_id: "dl1", queued_at: 1767225600 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.path.startsWith("/v1/") ? req.headers.get("authorization") === "Bearer fake-app" : req.headers.get("authorization") === "Basic ZmFrZS1jdXN0b21lci1pby1zaXRlaWQ6ZmFrZS1jdXN0b21lci1pby10cmFja2tleQ==";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Customer.io on ${startFake().url}`);
