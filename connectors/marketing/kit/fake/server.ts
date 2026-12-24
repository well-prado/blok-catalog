// A fake Kit on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the kit connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [message] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v4/subscribers", () => Response.json({ subscriber: { id: 5, email_address: "ada@example.com", first_name: "Ada", state: "active", fields: {} } }, { status: 201 })],
  ["POST", "/v4/tags/3/subscribers", () => Response.json({ subscriber: { id: 5, tagged_at: "2026-01-01T00:00:00Z" } }, { status: 201 })],
  ["GET", "/v4/tags", () => Response.json({ tags: [{ id: 3, name: "News" }], pagination: { has_previous_page: false, has_next_page: true, start_cursor: "a", end_cursor: "b", per_page: 500 } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-kit-api-key") === "fake-kit-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Kit on ${startFake().url}`);
