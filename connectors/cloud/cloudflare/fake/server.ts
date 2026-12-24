// A fake Cloudflare on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the cloudflare connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ success: false, errors: [{ code: 1, message }], messages: [], result: null });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/zones", () => Response.json({ success: true, result: [{ id: "z1", name: "example.com", status: "active" }], result_info: { page: 1, total_count: 1 } })],
  ["GET", "/zones/z1/dns_records", () => Response.json({ success: true, result: [{ id: "r1", type: "A", name: "app.example.com", content: "192.0.2.1", ttl: 1, proxied: true, comment: null, created_on: "2026-01-01T00:00:00Z" }], result_info: { total_count: 1 } })],
  ["POST", "/zones/z1/dns_records", () => Response.json({ success: true, errors: [], messages: [], result: { id: "r1", type: "A", name: "app.example.com", content: "192.0.2.1", ttl: 1, proxied: true, comment: null, created_on: "2026-01-01T00:00:00Z" } })],
  ["PATCH", "/zones/z1/dns_records/r1", () => Response.json({ success: true, errors: [], messages: [], result: { id: "r1", type: "A", name: "app.example.com", content: "192.0.2.1", ttl: 1, proxied: true, comment: null, created_on: "2026-01-01T00:00:00Z" } })],
  ["DELETE", "/zones/z1/dns_records/r1", () => Response.json({ success: true, errors: [], messages: [], result: { id: "r1" } })],
  ["POST", "/zones/z1/purge_cache", () => Response.json({ success: true, errors: [], messages: [], result: { id: "z1" } })],
  ["POST", "/accounts/acc1/ai/run/@cf/meta/llama-3.1-8b-instruct", () => Response.json({ success: true, errors: [], messages: [], result: { response: "Olá!" } })],
  ["GET", "/accounts/acc1/storage/kv/namespaces/ns1/values/a%2Fb", () => new Response("oi")],
  ["PUT", "/accounts/acc1/storage/kv/namespaces/ns1/values/k", () => Response.json({ success: true, errors: [], messages: [], result: {} })],
  ["POST", "/accounts/acc1/d1/database/d1/query", () => Response.json({ success: true, errors: [], messages: [], result: [{ success: true, results: [{ id: 1 }], meta: { changes: 0, last_row_id: 0, rows_read: 1 } }] })],
  ["POST", "/accounts/acc1/browser-rendering/markdown", () => Response.json({ success: true, result: "# Example", meta: { status: 200, title: "Example", finalUrl: "https://example.com/" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-cloudflare-apitoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Cloudflare on ${startFake().url}`);
