// A fake CouchDB on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the couchdb connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: "x", reason: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/loja/pedido%3A1", () => Response.json({ _id: "pedido:1", _rev: "1-a", total: 3 })],
  ["PUT", "/loja/pedido%3A1", () => Response.json({ ok: true, id: "pedido:1", rev: "2-b" })],
  ["POST", "/loja/_find", () => Response.json({ docs: [{ _id: "a", _rev: "1-a", total: 3 }], bookmark: "g1" })],
  ["DELETE", "/loja/pedido%3A1", () => Response.json({ ok: true, id: "pedido:1", rev: "2-b" })],
  ["GET", "/loja/_changes", () => Response.json({ results: [{ seq: "2-y", id: "a", changes: [{ rev: "1-a" }], doc: { _id: "a", _rev: "1-a", total: 3 } }, { seq: "3-z", id: "b", deleted: true, changes: [{ rev: "2-b" }], doc: { _id: "b", _rev: "2-b", _deleted: true } }], last_seq: "3-z", pending: 0 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1jb3VjaGRiLXVzZXJuYW1lOmZha2UtY291Y2hkYi1wYXNzd29yZA==";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake CouchDB on ${startFake().url}`);
