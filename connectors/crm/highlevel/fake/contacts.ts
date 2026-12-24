// A fake HighLevel on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/contacts.ts   (prints its URL; bind it as the highlevel connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: "FAKE", message, details: {} } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/contacts/c1", () => Response.json({ contact: { id: "c1", firstName: "Ana", lastName: "Dias", email: "ana@example.com", tags: ["vip"], dateAdded: "2026-12-01T00:00:00Z", customFields: [{ id: "f1", value: "x" }] } })],
  ["POST", "/contacts/search", () => Response.json({ contacts: [{ id: "c1", firstName: "Ana", lastName: "Dias", email: "ana@example.com", tags: ["vip"], dateAdded: "2026-12-01T00:00:00Z", customFields: [{ id: "f1", value: "x" }] }], total: 1 })],
  ["POST", "/contacts/c1/tags", () => Response.json({ tags: ["vip"], tagsAdded: ["vip"] })],
  ["POST", "/contacts/c1/notes", () => Response.json({ note: { id: "n1" } })],
  ["POST", "/contacts/c1/tasks", () => Response.json({ task: { id: "t1" } })],
  ["GET", "/marketplace/webhook/verification-key/*", (req) => req.path.endsWith("unknown_12345678") ? Response.json({ message: "no key" }, { status: 404 }) : Response.json({ algorithm: "Ed25519", publicKey: "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA6kpsY+KcUgq+9VB7Ey7F+ZVHdq6+vnuSQh7qaRRG0iw=\n-----END PUBLIC KEY-----\n" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-highlevel-token";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake HighLevel on ${startFake().url}`);
