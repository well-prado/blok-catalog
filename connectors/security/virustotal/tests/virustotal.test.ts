// The virustotal nodes against the fake VirusTotal: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import scanUrl from "../nodes/v1/virustotal/scan-url/scan-url";
import scanUrlContract from "../nodes/v1/virustotal/scan-url/scan-url.contract.json";
import scanFile from "../nodes/v1/virustotal/scan-file/scan-file";
import scanFileContract from "../nodes/v1/virustotal/scan-file/scan-file.contract.json";
import getAnalysis from "../nodes/v1/virustotal/get-analysis/get-analysis";
import getAnalysisContract from "../nodes/v1/virustotal/get-analysis/get-analysis.contract.json";
import getUrlReport from "../nodes/v1/virustotal/get-url-report/get-url-report";
import getUrlReportContract from "../nodes/v1/virustotal/get-url-report/get-url-report.contract.json";
import getFileReport from "../nodes/v1/virustotal/get-file-report/get-file-report";
import getFileReportContract from "../nodes/v1/virustotal/get-file-report/get-file-report.contract.json";
import getDomainReport from "../nodes/v1/virustotal/get-domain-report/get-domain-report";
import getDomainReportContract from "../nodes/v1/virustotal/get-domain-report/get-domain-report.contract.json";
import getIpReport from "../nodes/v1/virustotal/get-ip-report/get-ip-report";
import getIpReportContract from "../nodes/v1/virustotal/get-ip-report/get-ip-report.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-virustotal-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { virustotal: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("virustotal/scan-url@1", () => {
  const input = { url: "https://example.com/a?b=1" };

  test("POST /urls: what it sends and what it answers", async () => {
    const out = await scanUrl(input as any, ctx());
    expect(out).toEqual({ analysisId: "u-abc-1" } as any);
    fits(out, scanUrlContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/urls");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ url: "https://example.com/a?b=1" });
  });

  test("a used up day is quota_exceeded, too many in a minute rate_limited", async () => {
    for (const [code, want] of [["QuotaExceededError", "quota_exceeded"], ["TooManyRequestsError", "rate_limited"]] as const) {
      fake.script({ path: "/urls", status: 429, body: { error: { code, message: "slow" } } });
      expect((await failure(scanUrl(input, ctx()), scanUrlContract, conn)).code).toBe(want);
    }
  });
});

describe("virustotal/scan-file@1", () => {
  const input = { filename: "a.txt", contentBase64: "b2s=" };

  test("POST /files: what it sends and what it answers", async () => {
    const out = await scanFile(input as any, ctx());
    expect(out).toEqual({ analysisId: "ZjE6MQ==", sha256: "2689367b205c16ce32ed4200942b8b8b1e262dfc70d9bc9fbc77c49699a4f1df" } as any);
    fits(out, scanFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/files");
  });
});

describe("virustotal/get-analysis@1", () => {
  const input = { analysisId: "u-abc-1" };

  test("GET /analyses/u-abc-1: what it sends and what it answers", async () => {
    const out = await getAnalysis(input as any, ctx());
    expect(out).toEqual({ state: "succeeded", stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9 }, flagged: [ { engine: "Avast", category: "malicious", result: "Phishing" } ] } as any);
    fits(out, getAnalysisContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/analyses/u-abc-1");
  });

  test("one still in the queue has no verdicts", async () => {
    fake.script({ path: "/analyses/u-abc-1", body: { data: { attributes: { status: "queued", stats: {}, results: {} } } } });
    expect(await getAnalysis(input, ctx())).toEqual({ state: "queued", stats: { malicious: 0, suspicious: 0, harmless: 0, undetected: 0 }, flagged: [] });
  });
});

describe("virustotal/get-url-report@1", () => {
  const input = { url: "https://example.com/a" };

  test("GET /urls/aHR0cHM6Ly9leGFtcGxlLmNvbS9h: what it sends and what it answers", async () => {
    const out = await getUrlReport(input as any, ctx());
    expect(out).toEqual({ stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9 }, flagged: [ { engine: "Avast", category: "malicious", result: "Phishing" } ], reputation: -5, analyzedAt: "2026-02-02T02:40:00.000Z", finalUrl: "https://example.com/b", title: "Entre" } as any);
    fits(out, getUrlReportContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/urls/aHR0cHM6Ly9leGFtcGxlLmNvbS9h");
  });
});

describe("virustotal/get-file-report@1", () => {
  const input = { hash: "d41d8cd98f00b204e9800998ecf8427e" };

  test("GET /files/d41d8cd98f00b204e9800998ecf8427e: what it sends and what it answers", async () => {
    const out = await getFileReport(input as any, ctx());
    expect(out).toEqual({ stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9 }, flagged: [ { engine: "Avast", category: "malicious", result: "Phishing" } ], reputation: -5, analyzedAt: "2026-02-02T02:40:00.000Z", name: "nota.pdf.exe", type: "Win32 EXE", size: 120 } as any);
    fits(out, getFileReportContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/files/d41d8cd98f00b204e9800998ecf8427e");
  });
});

describe("virustotal/get-domain-report@1", () => {
  const input = { domain: "example.com" };

  test("GET /domains/example.com: what it sends and what it answers", async () => {
    const out = await getDomainReport(input as any, ctx());
    expect(out).toEqual({ stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9 }, flagged: [ { engine: "Avast", category: "malicious", result: "Phishing" } ], reputation: -5, analyzedAt: "2026-02-02T02:40:00.000Z", registrar: "R", createdAt: "2026-02-02T02:40:00.000Z" } as any);
    fits(out, getDomainReportContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/domains/example.com");
  });
});

describe("virustotal/get-ip-report@1", () => {
  const input = { ip: "192.0.2.1" };

  test("GET /ip_addresses/192.0.2.1: what it sends and what it answers", async () => {
    const out = await getIpReport(input as any, ctx());
    expect(out).toEqual({ stats: { malicious: 1, suspicious: 0, harmless: 60, undetected: 9 }, flagged: [ { engine: "Avast", category: "malicious", result: "Phishing" } ], reputation: -5, analyzedAt: "2026-02-02T02:40:00.000Z", country: "BR", network: "Rede" } as any);
    fits(out, getIpReportContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/ip_addresses/192.0.2.1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [scanUrl, { url: "https://example.com/a?b=1" }, scanUrlContract, "/urls"],
  [scanFile, { filename: "a.txt", contentBase64: "b2s=" }, scanFileContract, "/files"],
  [getAnalysis, { analysisId: "u-abc-1" }, getAnalysisContract, "/analyses/u-abc-1"],
  [getUrlReport, { url: "https://example.com/a" }, getUrlReportContract, "/urls/aHR0cHM6Ly9leGFtcGxlLmNvbS9h"],
  [getFileReport, { hash: "d41d8cd98f00b204e9800998ecf8427e" }, getFileReportContract, "/files/d41d8cd98f00b204e9800998ecf8427e"],
  [getDomainReport, { domain: "example.com" }, getDomainReportContract, "/domains/example.com"],
  [getIpReport, { ip: "192.0.2.1" }, getIpReportContract, "/ip_addresses/192.0.2.1"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { virustotal: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
