// A fake marketstack on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the marketstack connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: "fake", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/eod/latest", () => Response.json({ pagination: { limit: 1, offset: 0, count: 1, total: 1 }, data: [{ open: 270.1, high: 274.5, low: 269.2, close: 273.4, volume: 41000000, adj_close: 273.4, split_factor: 1, dividend: 0, name: "Apple Inc", exchange_code: "NASDAQ", asset_type: "Stock", price_currency: "usd", symbol: "AAPL", exchange: "XNAS", date: "2026-01-02T00:00:00+0000" }] })],
  ["GET", "/eod", () => Response.json({ pagination: { limit: 100, offset: 0, count: 1, total: 1 }, data: [{ open: 270.1, high: 274.5, low: 269.2, close: 273.4, volume: 41000000, adj_close: 273.4, split_factor: 1, dividend: 0, name: "Apple Inc", exchange_code: "NASDAQ", asset_type: "Stock", price_currency: "usd", symbol: "AAPL", exchange: "XNAS", date: "2026-01-02T00:00:00+0000" }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.query.get("access_key") === "fake-marketstack-accesskey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake marketstack on ${startFake().url}`);
