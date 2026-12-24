// A fake E-goi on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the egoi connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ type: "x", title: "Refused", status, detail: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/lists/1/contacts", () => Response.json({ contact_id: "abc123" }, { status: 201 })],
  ["PATCH", "/lists/1/contacts/abc123", () => Response.json({ contact_id: "abc123" })],
  ["GET", "/contacts/search", () => Response.json({ items: [{ contact_id: "abc123", list_id: 1 }] })],
  ["POST", "/lists/1/contacts/actions/attach-tag", () => Response.json({ result: "success" }, { status: 202 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("apikey") === "fake-egoi-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake E-goi on ${startFake().url}`);
