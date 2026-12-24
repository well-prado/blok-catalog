// A fake Resend on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/contacts.ts   (prints its URL; bind it as the resend connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ statusCode: status, name: "fake_error", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/emails/e1", () => Response.json({ object: "email", id: "e1", to: ["ana@example.com"], from: "hi@example.com", created_at: "2026-12-01", subject: "Hi", last_event: "delivered", scheduled_at: null })],
  ["POST", "/emails/e1/cancel", () => Response.json({ object: "email", id: "e1" })],
  ["PATCH", "/contacts/ana%40example.com", () => Response.json({ object: "contact", id: "c1" })],
  ["POST", "/contacts", () => Response.json({ object: "contact", id: "c2" })],
  ["DELETE", "/contacts/ana%40example.com", () => Response.json({ object: "contact", contact: "c1", deleted: true })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-resend-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Resend on ${startFake().url}`);
