// A fake Wise on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the wise connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ errors: [{ code: "FAKE", message, arguments: [] }] });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/rates", () => Response.json([{ rate: 6.25, source: "EUR", target: "BRL", time: "2026-01-01T00:00:00Z" }])],
  ["GET", "/profiles/101/balances", () => Response.json([{ id: 200, currency: "EUR", type: "STANDARD", name: null, amount: { value: 310.5, currency: "EUR" }, reservedAmount: { value: 0, currency: "EUR" } }])],
  ["POST", "/profiles/101/quotes", () => Response.json({ id: "q1", sourceCurrency: "GBP", targetCurrency: "USD", sourceAmount: 100, rate: 1.25, rateExpirationTime: "2026-01-01T00:00:00Z", paymentOptions: [{ disabled: true, fee: { total: 9 } }, { disabled: false, sourceAmount: 100, targetAmount: 124.5, fee: { transferwise: 0.4, payIn: 0, total: 0.4 } }] })],
  ["POST", "/transfers", () => Response.json({ id: 16521632, targetAccount: 8692237, quoteUuid: "8fa9be20-ba43-4b15-abbb-9424e1481050", status: "incoming_payment_waiting", rate: 1.25, sourceCurrency: "GBP", sourceValue: 100, targetCurrency: "USD", targetValue: 125, customerTransactionId: "x" })],
  ["GET", "/transfers/16521632", () => Response.json({ id: 16521632, targetAccount: 8692237, quoteUuid: "8fa9be20-ba43-4b15-abbb-9424e1481050", status: "incoming_payment_waiting", rate: 1.25, sourceCurrency: "GBP", sourceValue: 100, targetCurrency: "USD", targetValue: 125, customerTransactionId: "x" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-wise-apitoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Wise on ${startFake().url}`);
