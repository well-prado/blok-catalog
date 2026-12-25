// A fake Open-Meteo on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the open-meteo connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: true, reason: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/v1/search", () => Response.json({ results: [{ id: 3467865, name: "Campinas", latitude: -22.90556, longitude: -47.06083, country_code: "BR", timezone: "America/Sao_Paulo", population: 1031554, admin1: "São Paulo" }], generationtime_ms: 0.1 })],
  ["GET", "/v1/forecast", () => Response.json({ timezone: "America/Sao_Paulo", current_units: { time: "iso8601", interval: "seconds", temperature_2m: "°C" }, current: { time: "2026-02-02T10:00", interval: 900, temperature_2m: 27.1 }, hourly_units: { time: "iso8601", temperature_2m: "°C" }, hourly: { time: ["2026-02-02T00:00", "2026-02-02T01:00"], temperature_2m: [20.5, null] }, daily_units: { time: "iso8601", precipitation_sum: "mm" }, daily: { time: ["2026-02-02"], precipitation_sum: [3.2] } })],
  ["GET", "/v1/archive", () => Response.json({ timezone: "America/Sao_Paulo", current_units: { time: "iso8601", interval: "seconds", temperature_2m: "°C" }, current: { time: "2026-02-02T10:00", interval: 900, temperature_2m: 27.1 }, hourly_units: { time: "iso8601", temperature_2m: "°C" }, hourly: { time: ["2026-02-02T00:00", "2026-02-02T01:00"], temperature_2m: [20.5, null] }, daily_units: { time: "iso8601", precipitation_sum: "mm" }, daily: { time: ["2026-02-02"], precipitation_sum: [3.2] } })],
  ["GET", "/v1/air-quality", () => Response.json({ timezone: "GMT", current_units: { time: "iso8601", interval: "seconds", us_aqi: "USAQI" }, current: { time: "2026-02-02T10:00", interval: 3600, us_aqi: 130 } })],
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

if (import.meta.main) console.log(`fake Open-Meteo on ${startFake().url}`);
