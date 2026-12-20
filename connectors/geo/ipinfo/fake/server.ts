// A fake IPinfo API (GET /{ip}) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the ipinfo connection's apiBase and token)
// Answers follow IPinfo's documented shape: the place fields, {ip, bogon: true} for a reserved address, and
// {status, error: {title, message}} for a failure.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-ipinfo-token";

const places: Record<string, object> = {
  "8.8.8.8": {
    ip: "8.8.8.8",
    hostname: "dns.google",
    city: "Mountain View",
    region: "California",
    country: "US",
    loc: "37.4056,-122.0775",
    org: "AS15169 Google LLC",
    postal: "94043",
    timezone: "America/Los_Angeles",
    anycast: true,
  },
  "2804:14c::1": {
    ip: "2804:14c::1",
    city: "São Paulo",
    region: "São Paulo",
    country: "BR",
    loc: "-23.5475,-46.6361",
    org: "AS28573 Claro NXT Telecomunicacoes Ltda",
    postal: "01000-000",
    timezone: "America/Sao_Paulo",
  },
};
const BOGON = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cd])/i;

const error = (status: number, title: string, message: string) => Response.json({ status, error: { title, message } }, { status });

export function startFakeIpinfo() {
  return startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`)
      return error(403, "Unknown token", "Please ensure you've entered your token correctly. Refer to https://ipinfo.io/developers for details, or contact us at support@ipinfo.io for help");
    const ip = decodeURIComponent(req.path.slice(1));
    if (BOGON.test(ip)) return Response.json({ ip, bogon: true });
    const place = places[ip];
    if (place) return Response.json(place);
    if (/^[\d.]+$|:/.test(ip)) return Response.json({ ip, city: "Nowhere", country: "ZZ", loc: "0.0000,0.0000", timezone: "UTC" });
    return error(404, "Wrong ip", "Please provide a valid IP address");
  });
}

if (import.meta.main) {
  const fake = startFakeIpinfo();
  console.log(`fake IPinfo on ${fake.url}  (token: ${FAKE_TOKEN})`);
}
