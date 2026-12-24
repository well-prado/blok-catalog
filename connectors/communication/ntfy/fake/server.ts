// A fake ntfy on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the ntfy connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: status * 100, http: status, error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/", () => Response.json({ id: "m1", sequence_id: "s1", time: 1770000000, event: "message", topic: "loja", title: "Pedido", message: "oi", priority: 4, tags: ["tada"], click: "https://example.com/42" })],
  ["PUT", "/loja", () => Response.json({ id: "m2", time: 1770000000, event: "message", topic: "loja", message: "Olá", attachment: { name: "ação.txt", size: 2, url: "https://ntfy.sh/file/m2.txt" } })],
  ["GET", "/loja/json", () => new Response(`${JSON.stringify({ id: "m1", sequence_id: "s1", time: 1770000000, event: "message", topic: "loja", title: "Pedido", message: "oi", priority: 4, tags: ["tada"], click: "https://example.com/42" })}\n{"id":"d1","time":1770000001,"event":"message_delete","topic":"loja"}\n`)],
  ["DELETE", "/loja/s1", () => Response.json({ id: "d1", event: "message_delete" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => true;

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake ntfy on ${startFake().url}`);
