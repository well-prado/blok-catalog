// A fake Twelve Data on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the twelve-data connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: status, message, status: "error" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/quote", () => Response.json({ symbol: "AAPL", name: "Apple", exchange: "NASDAQ", currency: "USD", datetime: "2026-12-24", timestamp: 1770000000, open: "343.57", high: "345.83", low: "342.6", close: "345.67", volume: "12929927", previous_close: "342.43", percent_change: "0.946", is_market_open: false })],
  ["GET", "/time_series", () => Response.json({ meta: { symbol: "AAPL", interval: "1day", currency: "USD", type: "Common Stock" }, values: [{ datetime: "2026-12-24", open: "343.57", high: "345.83", low: "342.6", close: "345.67", volume: "12929927" }], status: "ok" })],
  ["GET", "/exchange_rate", () => Response.json({ symbol: "USD/BRL", rate: 5.5, timestamp: 1770000000 })],
  ["GET", "/symbol_search", () => Response.json({ data: [{ symbol: "PETR4", instrument_name: "Petrobras PN", exchange: "Bovespa", mic_code: "BVMF", instrument_type: "Common Stock", country: "Brazil", currency: "BRL" }], status: "ok" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "apikey fake-twelve-data-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Twelve Data on ${startFake().url}`);
