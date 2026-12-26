// The securityscorecard nodes against the fake SecurityScorecard: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import getCompany from "../nodes/v1/securityscorecard/get-company/get-company";
import getCompanyContract from "../nodes/v1/securityscorecard/get-company/get-company.contract.json";
import listFactors from "../nodes/v1/securityscorecard/list-factors/list-factors";
import listFactorsContract from "../nodes/v1/securityscorecard/list-factors/list-factors.contract.json";
import listIssues from "../nodes/v1/securityscorecard/list-issues/list-issues";
import listIssuesContract from "../nodes/v1/securityscorecard/list-issues/list-issues.contract.json";
import listScores from "../nodes/v1/securityscorecard/list-scores/list-scores";
import listScoresContract from "../nodes/v1/securityscorecard/list-scores/list-scores.contract.json";
import listEvents from "../nodes/v1/securityscorecard/list-events/list-events";
import listEventsContract from "../nodes/v1/securityscorecard/list-events/list-events.contract.json";
import listPortfolios from "../nodes/v1/securityscorecard/list-portfolios/list-portfolios";
import listPortfoliosContract from "../nodes/v1/securityscorecard/list-portfolios/list-portfolios.contract.json";
import listPortfolioCompanies from "../nodes/v1/securityscorecard/list-portfolio-companies/list-portfolio-companies";
import listPortfolioCompaniesContract from "../nodes/v1/securityscorecard/list-portfolio-companies/list-portfolio-companies.contract.json";
import createPortfolio from "../nodes/v1/securityscorecard/create-portfolio/create-portfolio";
import createPortfolioContract from "../nodes/v1/securityscorecard/create-portfolio/create-portfolio.contract.json";
import addToPortfolio from "../nodes/v1/securityscorecard/add-to-portfolio/add-to-portfolio";
import addToPortfolioContract from "../nodes/v1/securityscorecard/add-to-portfolio/add-to-portfolio.contract.json";
import removeFromPortfolio from "../nodes/v1/securityscorecard/remove-from-portfolio/remove-from-portfolio";
import removeFromPortfolioContract from "../nodes/v1/securityscorecard/remove-from-portfolio/remove-from-portfolio.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-securityscorecard-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { securityscorecard: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("securityscorecard/get-company@1", () => {
  const input = { domain: "example.com" };

  test("GET /companies/example.com: what it sends and what it answers", async () => {
    const out = await getCompany(input as any, ctx());
    expect(out).toEqual({ domain: "example.com", name: "Example", grade: "B", score: 85, industry: "technology", change30Days: -3 } as any);
    fits(out, getCompanyContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/companies/example.com");
  });
});

describe("securityscorecard/list-factors@1", () => {
  const input = { domain: "example.com", severity: "high" };

  test("GET /companies/example.com/factors: what it sends and what it answers", async () => {
    const out = await listFactors(input as any, ctx());
    expect(out).toEqual({ factors: [ { name: "patching_cadence", grade: "C", score: 70, issues: [ { type: "patching_cadence_high", severity: "high", count: 2 } ] } ] } as any);
    fits(out, listFactorsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/companies/example.com/factors");
    expect(Object.fromEntries(req.query)).toEqual({ severity: "high" });
  });
});

describe("securityscorecard/list-issues@1", () => {
  const input = { domain: "example.com", types: [ "a", "b" ] };

  test("GET /companies/example.com/active-issues: what it sends and what it answers", async () => {
    const out = await listIssues(input as any, ctx());
    expect(out).toEqual({ issues: [ { type: "a", issueId: "i1", domain: "www.example.com", count: 1, firstSeenAt: "2026-01-01T00:00:00Z", lastSeenAt: "2026-01-02T00:00:00Z" } ], total: 1 } as any);
    fits(out, listIssuesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/companies/example.com/active-issues");
    expect(Object.fromEntries(req.query)).toEqual({ issue_types: "a,b" });
  });
});

describe("securityscorecard/list-scores@1", () => {
  const input = { domain: "example.com", from: "2026-01-01" };

  test("GET /companies/example.com/history/score: what it sends and what it answers", async () => {
    const out = await listScores(input as any, ctx());
    expect(out).toEqual({ scores: [ { date: "2026-01-01T00:00:00.000Z", score: 85 } ] } as any);
    fits(out, listScoresContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/companies/example.com/history/score");
    expect(Object.fromEntries(req.query)).toEqual({ from: "2026-01-01" });
  });
});

describe("securityscorecard/list-events@1", () => {
  const input = { domain: "example.com", from: "2026-01-01" };

  test("GET /companies/example.com/history/events/: what it sends and what it answers", async () => {
    const out = await listEvents(input as any, ctx());
    expect(out).toEqual({ events: [ { eventId: "9", date: "2026-01-02T00:00:00.000Z", type: "issues", issueType: "a", severity: "high", factor: "patching_cadence", count: 2, scoreImpact: -1.5 } ] } as any);
    fits(out, listEventsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/companies/example.com/history/events/");
    expect(Object.fromEntries(req.query)).toEqual({ date_from: "2026-01-01" });
  });
});

describe("securityscorecard/list-portfolios@1", () => {
  const input = {};

  test("GET /portfolios: what it sends and what it answers", async () => {
    const out = await listPortfolios(input as any, ctx());
    expect(out).toEqual({ portfolios: [ { portfolioId: "65f0c0ffee5a7d3b2c4e8a10", name: "Suppliers", description: "", privacy: "shared" } ] } as any);
    fits(out, listPortfoliosContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/portfolios");
  });
});

describe("securityscorecard/list-portfolio-companies@1", () => {
  const input = { portfolioId: "65f0c0ffee5a7d3b2c4e8a10", grade: "B" };

  test("GET /portfolios/65f0c0ffee5a7d3b2c4e8a10/companies: what it sends and what it answers", async () => {
    const out = await listPortfolioCompanies(input as any, ctx());
    expect(out).toEqual({ companies: [ { domain: "example.com", name: "Example", grade: "B", score: 85, industry: "technology", change30Days: 1 } ], total: 1 } as any);
    fits(out, listPortfolioCompaniesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/portfolios/65f0c0ffee5a7d3b2c4e8a10/companies");
    expect(Object.fromEntries(req.query)).toEqual({ grade: "B" });
  });
});

describe("securityscorecard/create-portfolio@1", () => {
  const input = { name: "Suppliers" };

  test("POST /portfolios: what it sends and what it answers", async () => {
    const out = await createPortfolio(input as any, ctx());
    expect(out).toEqual({ status: "created", portfolioId: "65f0c0ffee5a7d3b2c4e8a10" } as any);
    fits(out, createPortfolioContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/portfolios");
    expect(req.body).toEqual({ name: "Suppliers" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPortfolio(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPortfolioContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("securityscorecard/add-to-portfolio@1", () => {
  const input = { portfolioId: "65f0c0ffee5a7d3b2c4e8a10", domain: "example.com" };

  test("PUT /portfolios/65f0c0ffee5a7d3b2c4e8a10/companies/example.com: what it sends and what it answers", async () => {
    const out = await addToPortfolio(input as any, ctx());
    expect(out).toEqual({ company: { domain: "example.com", name: "Example", grade: "B", score: 85, industry: "technology" } } as any);
    fits(out, addToPortfolioContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/portfolios/65f0c0ffee5a7d3b2c4e8a10/companies/example.com");
  });
});

describe("securityscorecard/remove-from-portfolio@1", () => {
  const input = { portfolioId: "65f0c0ffee5a7d3b2c4e8a10", domain: "example.com" };

  test("DELETE /portfolios/65f0c0ffee5a7d3b2c4e8a10/companies/example.com: what it sends and what it answers", async () => {
    const out = await removeFromPortfolio(input as any, ctx());
    expect(out).toEqual({ status: "removed" } as any);
    fits(out, removeFromPortfolioContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/portfolios/65f0c0ffee5a7d3b2c4e8a10/companies/example.com");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getCompany, { domain: "example.com" }, getCompanyContract, "/companies/example.com"],
  [listFactors, { domain: "example.com", severity: "high" }, listFactorsContract, "/companies/example.com/factors"],
  [listIssues, { domain: "example.com", types: [ "a", "b" ] }, listIssuesContract, "/companies/example.com/active-issues"],
  [listScores, { domain: "example.com", from: "2026-01-01" }, listScoresContract, "/companies/example.com/history/score"],
  [listEvents, { domain: "example.com", from: "2026-01-01" }, listEventsContract, "/companies/example.com/history/events/"],
  [listPortfolios, {}, listPortfoliosContract, "/portfolios"],
  [listPortfolioCompanies, { portfolioId: "65f0c0ffee5a7d3b2c4e8a10", grade: "B" }, listPortfolioCompaniesContract, "/portfolios/65f0c0ffee5a7d3b2c4e8a10/companies"],
  [createPortfolio, { name: "Suppliers" }, createPortfolioContract, "/portfolios"],
  [addToPortfolio, { portfolioId: "65f0c0ffee5a7d3b2c4e8a10", domain: "example.com" }, addToPortfolioContract, "/portfolios/65f0c0ffee5a7d3b2c4e8a10/companies/example.com"],
  [removeFromPortfolio, { portfolioId: "65f0c0ffee5a7d3b2c4e8a10", domain: "example.com" }, removeFromPortfolioContract, "/portfolios/65f0c0ffee5a7d3b2c4e8a10/companies/example.com"],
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

  test("a wrong key, which comes as a 400: unauthorized", async () => {
    fake.script({ path, status: 400, body: { error: { message: "Invalid Authorization header. Verify you included a valid API key.", statusCode: 400 } }, times: 2 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("unauthorized");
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
    const e: any = await run(input, ctx({ connections: { securityscorecard: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
