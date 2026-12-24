// A fake SecurityScorecard on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the securityscorecard connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { message, statusCode: status } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/companies/example.com", () => Response.json({ name: "Example", domain: "example.com", grade: "B", score: 85, industry: "technology", size: "size_51_to_200", last30day_score_change: -3 })],
  ["GET", "/companies/example.com/factors", () => Response.json({ entries: [{ name: "patching_cadence", score: 70, grade: "C", issue_summary: [{ type: "patching_cadence_high", severity: "high", count: 2 }] }], total: 1 })],
  ["GET", "/companies/example.com/active-issues", () => Response.json({ issue_types: [{ name: "a", issues: [{ issue_id: "i1", issue_count: 1, domain: "www.example.com", first_seen_time: "2026-01-01T00:00:00Z", last_seen_time: "2026-01-02T00:00:00Z" }], issues_count: 1 }], total_active_issues: 1 })],
  ["GET", "/companies/example.com/history/score", () => Response.json({ entries: [{ domain: "example.com", date: "2026-01-01T00:00:00.000Z", score: 85 }] })],
  ["GET", "/companies/example.com/history/events/", () => Response.json({ entries: [{ id: 9, date: "2026-01-02T00:00:00.000Z", event_type: "issues", group_status: "active", issue_count: 2, total_score_impact: -1.5, issue_type: "a", severity: "high", factor: "patching_cadence" }] })],
  ["GET", "/portfolios", () => Response.json({ entries: [{ id: "65f0c0ffee5a7d3b2c4e8a10", name: "Suppliers", privacy: "shared" }], total: 1 })],
  ["GET", "/portfolios/65f0c0ffee5a7d3b2c4e8a10/companies", () => Response.json({ entries: [{ name: "Example", domain: "example.com", grade: "B", score: 85, industry: "technology", last30days_score_change: 1 }], total: 1 })],
  ["POST", "/portfolios", () => Response.json({ id: "65f0c0ffee5a7d3b2c4e8a10", name: "Suppliers" })],
  ["PUT", "/portfolios/65f0c0ffee5a7d3b2c4e8a10/companies/example.com", () => Response.json({ name: "Example", domain: "example.com", grade: "B", score: 85, industry: "technology", size: "size_51_to_200", last30day_score_change: -3 })],
  ["DELETE", "/portfolios/65f0c0ffee5a7d3b2c4e8a10/companies/example.com", () => new Response(null, { status: 204 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Token fake-securityscorecard-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake SecurityScorecard on ${startFake().url}`);
