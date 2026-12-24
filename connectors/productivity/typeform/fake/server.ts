// A fake Typeform on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the typeform connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: "FAKE", description: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/forms", () => Response.json({ items: [{ id: "F1", title: "Leads", last_updated_at: "2026-12-01T00:00:00Z", _links: { display: "https://form.typeform.com/to/F1" } }], total_items: 1, page_count: 1 })],
  ["GET", "/forms/F1/responses", () => Response.json({ items: [{ response_id: "r1", token: "r1", submitted_at: "2026-12-01T10:00:00Z", hidden: { from: "ads" }, calculated: { score: 2 }, answers: [{ type: "email", email: "ana@example.com", field: { id: "f1", ref: "email", type: "email" } }, { type: "choices", choices: { labels: ["A", "B"] }, field: { id: "f2", ref: "pick", type: "multiple_choice" } }] }], total_items: 9, page_count: 9 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-typeform-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Typeform on ${startFake().url}`);
