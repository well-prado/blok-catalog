// A fake Blotato on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the blotato connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/users/me/accounts", () => Response.json({ items: [{ id: "98432", platform: "twitter", fullname: "Loja", username: "loja" }] })],
  ["GET", "/users/me/accounts/98433/subaccounts", () => Response.json({ items: [{ id: "123", accountId: "98433", name: "Loja" }] })],
  ["POST", "/posts", () => Response.json({ postSubmissionId: "s1" }, { status: 201 })],
  ["GET", "/posts/s1", () => Response.json({ postSubmissionId: "s1", status: "published", publicUrl: "https://x.com/loja/status/1" })],
  ["GET", "/schedules", () => Response.json({ items: [{ id: "sch_1", scheduledAt: "2026-01-01T00:00:00Z", account: { id: "98432", username: "loja" }, draft: { accountId: "98432", content: { text: "Oi", mediaUrls: [], platform: "twitter" }, target: { targetType: "twitter" } } }], count: "1", cursor: "c1" })],
  ["DELETE", "/schedules/sch_1", () => new Response(null, { status: 204 })],
  ["POST", "/media/uploads", (req) => Response.json({ presignedUrl: `http://${req.headers.get("host")}/upload/sign/a.jpg`, publicUrl: "https://database.blotato.io/a.jpg" }, { status: 201 })],
  ["PUT", "/upload/sign/a.jpg", () => Response.json({ Key: "a.jpg" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.path.startsWith("/upload/") || req.headers.get("blotato-api-key") === "fake-blotato-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Blotato on ${startFake().url}`);
