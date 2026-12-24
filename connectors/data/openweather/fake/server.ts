// A fake OpenWeather on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the openweather connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

const NOW = { dt: 1767225600, main: { temp: 24.5, feels_like: 25, humidity: 70 }, weather: [{ main: "Rain", description: "chuva leve" }], wind: { speed: 3.1 }, rain: { "3h": 1.2 }, pop: 0.8 };

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ cod: status, message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/data/2.5/weather", () => Response.json(NOW)],
  ["GET", "/data/2.5/forecast", () => Response.json({ list: [NOW], city: { name: "São Paulo" } })],
  ["GET", "/geo/1.0/direct", () => Response.json([{ name: "São Paulo", state: "São Paulo", country: "BR", lat: -23.55, lon: -46.63 }])],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.query.get("appid") === "fake-openweather-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake OpenWeather on ${startFake().url}`);
