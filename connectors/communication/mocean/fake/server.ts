// A fake Mocean on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the mocean connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status: 24, err_msg: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/sms", () => Response.json({ messages: [{ status: 0, receiver: "60123456789", msgid: "cust1" }] }, { status: 202 })],
  ["GET", "/report/message", () => Response.json({ status: 0, message_status: 1, msgid: "cust1", credit_deducted: 0.0321 })],
  ["POST", "/verify/req/sms", () => Response.json({ status: 0, reqid: "r1", to: "60123456789", is_number_reachable: "unknown" })],
  ["POST", "/verify/check", () => Response.json({ status: 0, reqid: "r1", msgid: "m1", price: "0.35", currency: "MYR" })],
  ["GET", "/account/balance", () => Response.json({ status: 0, value: 100.5 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-mocean-apitoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Mocean on ${startFake().url}`);
