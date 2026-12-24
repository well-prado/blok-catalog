// A fake Vapi on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the vapi connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, error: "Refused", statusCode: status });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/call", () => Response.json({ id: "c1", type: "outboundPhoneCall", status: "scheduled" }, { status: 201 })],
  ["GET", "/call/c1", () => Response.json({"id":"c1","type":"outboundPhoneCall","status":"ended","endedReason":"customer-ended-call","customer":{"number":"+5511999999999"},"startedAt":"2026-01-01T00:00:00Z","endedAt":"2026-01-01T00:01:00Z","cost":0.05,"analysis":{"summary":"Quer comprar","successEvaluation":"true","structuredData":{"interested":true}},"artifact":{"transcript":"AI: Oi","recordingUrl":"https://storage.vapi.ai/c1.wav"}})],
  ["GET", "/call", () => Response.json([{"id":"c1","type":"outboundPhoneCall","status":"ended","endedReason":"customer-ended-call","customer":{"number":"+5511999999999"},"startedAt":"2026-01-01T00:00:00Z","endedAt":"2026-01-01T00:01:00Z","cost":0.05,"createdAt":"2026-01-01T00:00:00Z"}])],
  ["GET", "/assistant", () => Response.json([{ id: "a1", name: "Vendas" }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-vapi-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Vapi on ${startFake().url}`);
