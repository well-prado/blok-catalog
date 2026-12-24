// A fake Retell AI on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the retell connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status: "error", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/v2/create-phone-call", () => Response.json({ call_type: "phone_call", call_id: "c1", agent_id: "ag1", call_status: "registered" }, { status: 201 })],
  ["POST", "/v3/create-web-call", () => Response.json({ call_id: "c2", access_token: "t1", transport: "gateway", ice_servers: [], expires_at: 1770000000000 }, { status: 201 })],
  ["GET", "/v2/get-call/c1", () => Response.json({"call_type":"phone_call","call_id":"c1","agent_id":"ag1","call_status":"ended","direction":"outbound","from_number":"+15551230000","to_number":"+5511999999999","start_timestamp":1770000000000,"duration_ms":60000,"disconnection_reason":"user_hangup","transcript":"Agent: Oi","recording_url":"https://example.com/c1.wav","call_analysis":{"call_summary":"Quer comprar","in_voicemail":false,"user_sentiment":"Positive","call_successful":true,"custom_analysis_data":{"interest":"high"}},"metadata":{"order":"1"}})],
  ["POST", "/v3/list-calls", () => Response.json({ items: [{"call_type":"phone_call","call_id":"c1","agent_id":"ag1","call_status":"ended","direction":"outbound","from_number":"+15551230000","to_number":"+5511999999999","start_timestamp":1770000000000,"duration_ms":60000,"disconnection_reason":"user_hangup","transcript":"Agent: Oi","recording_url":"https://example.com/c1.wav","call_analysis":{"call_summary":"Quer comprar","in_voicemail":false,"user_sentiment":"Positive","call_successful":true,"custom_analysis_data":{"interest":"high"}},"metadata":{"order":"1"}}], has_more: true, pagination_key: "k1" })],
  ["POST", "/v2/stop-call/c1", () => new Response(null, { status: 204 })],
  ["POST", "/v2/list-agents", () => Response.json({ items: [{ agent_id: "ag1", agent_name: "Vendas", channel: "voice", is_suspended: false }], has_more: false })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-retell-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Retell AI on ${startFake().url}`);
