// A fake WAHA on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the waha connection's serverUrl)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, error: "Refused", statusCode: status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/sendText", () => Response.json({ id: "true_5511999999999@c.us_AAA", timestamp: 1770000000 }, { status: 201 })],
  ["POST", "/api/sendFile", () => Response.json({ id: "true_5511999999999@c.us_BBB" }, { status: 201 })],
  ["GET", "/api/contacts/check-exists", () => Response.json({ numberExists: true, chatId: "5511999999999@c.us" })],
  ["POST", "/api/sessions", () => Response.json({ name: "loja", status: "STARTING", config: {} }, { status: 201 })],
  ["GET", "/api/sessions/default", () => Response.json({ name: "default", status: "WORKING", me: { id: "5511888888888@c.us", pushName: "Loja" } })],
  ["GET", "/api/default/auth/qr", () => Response.json({ value: "2@abc" })],
  ["GET", "/api/default/chats/5511999999999%40c.us/messages", () => Response.json([{ id: "false_5511999999999@c.us_AAA", timestamp: 1770000000, from: "5511999999999@c.us", fromMe: false, body: "Oi", hasMedia: false }])],
  ["POST", "/api/sendSeen", () => Response.json({}, { status: 201 })],
  ["PUT", "/api/sessions/default", () => Response.json({ name: "default", status: "STOPPED" })],
  ["POST", "/api/sessions/default/start", () => Response.json({ name: "default", status: "STARTING" }, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-waha-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake WAHA on ${startFake().url}`);
