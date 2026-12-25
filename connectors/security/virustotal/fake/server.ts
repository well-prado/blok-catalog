// A fake VirusTotal on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the virustotal connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: "X", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/urls", () => Response.json({ data: { type: "analysis", id: "u-abc-1" } })],
  ["POST", "/files", () => Response.json({ data: { type: "analysis", id: "ZjE6MQ==" } })],
  ["GET", "/analyses/u-abc-1", () => Response.json({ data: { id: "u-abc-1", type: "analysis", attributes: { status: "completed", date: 1770000000, stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9, timeout: 0 }, results: { Avast: { category: "malicious", engine_name: "Avast", method: "blacklist", result: "Phishing" }, BitDefender: { category: "harmless", engine_name: "BitDefender", result: "clean" } } } } })],
  ["GET", "/urls/aHR0cHM6Ly9leGFtcGxlLmNvbS9h", () => Response.json({ data: { id: "x1", type: "url", attributes: { last_analysis_stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9, timeout: 0 }, last_analysis_results: { Avast: { category: "malicious", engine_name: "Avast", method: "blacklist", result: "Phishing" }, BitDefender: { category: "harmless", engine_name: "BitDefender", result: "clean" } }, reputation: -5, last_analysis_date: 1770000000, last_final_url: "https://example.com/b", title: "Entre" } } })],
  ["GET", "/files/d41d8cd98f00b204e9800998ecf8427e", () => Response.json({ data: { id: "x1", type: "file", attributes: { last_analysis_stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9, timeout: 0 }, last_analysis_results: { Avast: { category: "malicious", engine_name: "Avast", method: "blacklist", result: "Phishing" }, BitDefender: { category: "harmless", engine_name: "BitDefender", result: "clean" } }, reputation: -5, last_analysis_date: 1770000000, meaningful_name: "nota.pdf.exe", type_description: "Win32 EXE", size: 120 } } })],
  ["GET", "/domains/example.com", () => Response.json({ data: { id: "x1", type: "domain", attributes: { last_analysis_stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9, timeout: 0 }, last_analysis_results: { Avast: { category: "malicious", engine_name: "Avast", method: "blacklist", result: "Phishing" }, BitDefender: { category: "harmless", engine_name: "BitDefender", result: "clean" } }, reputation: -5, last_analysis_date: 1770000000, registrar: "R", creation_date: 1770000000 } } })],
  ["GET", "/ip_addresses/192.0.2.1", () => Response.json({ data: { id: "x1", type: "ip_address", attributes: { last_analysis_stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9, timeout: 0 }, last_analysis_results: { Avast: { category: "malicious", engine_name: "Avast", method: "blacklist", result: "Phishing" }, BitDefender: { category: "harmless", engine_name: "BitDefender", result: "clean" } }, reputation: -5, last_analysis_date: 1770000000, country: "BR", as_owner: "Rede" } } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-apikey") === "fake-virustotal-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake VirusTotal on ${startFake().url}`);
