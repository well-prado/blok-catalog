// A fake CoinGecko on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the coingecko connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ status: { error_code: status, error_message: message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/simple/price", () => Response.json({ bitcoin: { brl: 272580, brl_24h_change: 2.5, last_updated_at: 1798113419 } })],
  ["GET", "/coins/markets", () => Response.json([{ id: "bitcoin", symbol: "btc", name: "Bitcoin", current_price: 48258, market_cap: 960000000000, market_cap_rank: 1, total_volume: 1000000, price_change_percentage_24h: 2.2 }])],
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

if (import.meta.main) console.log(`fake CoinGecko on ${startFake().url}`);
