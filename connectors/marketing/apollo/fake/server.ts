// A fake Apollo on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the apollo connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: "old", error_details: { code: "X", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/mixed_people/api_search", () => Response.json({ total_entries: 40, people: [{ id: "p1", first_name: "Ana", last_name_obfuscated: "Si***a", title: "CTO", has_email: true, organization: { name: "Loja" } }] })],
  ["POST", "/people/match", () => Response.json({ person: { ...{ id: "c1", first_name: "Ana", last_name: "Silva", name: "Ana Silva", title: "CTO", email: "ana@example.com", email_status: "verified", linkedin_url: null, organization_name: "Loja", city: "Campinas", country: "Brazil" }, organization: { id: "o1", name: "Loja" }, match_confidence: "high" } })],
  ["POST", "/mixed_companies/search", () => Response.json({ organizations: [{ id: "o1", name: "Loja", website_url: "http://www.loja.com", primary_domain: "loja.com", linkedin_url: "http://www.linkedin.com/company/loja", phone: "+55 11 5555", founded_year: 2015, industry: "retail", estimated_num_employees: 120, city: "Campinas", country: "Brazil", short_description: "Sells." }], pagination: { page: 1, per_page: 25, total_entries: 9, total_pages: 1 } })],
  ["GET", "/organizations/enrich", () => Response.json({ organization: { id: "o1", name: "Loja", website_url: "http://www.loja.com", primary_domain: "loja.com", linkedin_url: "http://www.linkedin.com/company/loja", phone: "+55 11 5555", founded_year: 2015, industry: "retail", estimated_num_employees: 120, city: "Campinas", country: "Brazil", short_description: "Sells." } })],
  ["POST", "/contacts", () => Response.json({ contact: { id: "c1", first_name: "Ana", last_name: "Silva", name: "Ana Silva", title: "CTO", email: "ana@example.com", email_status: "verified", linkedin_url: null, organization_name: "Loja", city: "Campinas", country: "Brazil" } })],
  ["PATCH", "/contacts/c1", () => Response.json({ contact: { id: "c1", first_name: "Ana", last_name: "Silva", name: "Ana Silva", title: "CTO", email: "ana@example.com", email_status: "verified", linkedin_url: null, organization_name: "Loja", city: "Campinas", country: "Brazil" } })],
  ["POST", "/contacts/search", () => Response.json({ contacts: [{ id: "c1", first_name: "Ana", last_name: "Silva", name: "Ana Silva", title: "CTO", email: "ana@example.com", email_status: "verified", linkedin_url: null, organization_name: "Loja", city: "Campinas", country: "Brazil" }], pagination: { total_entries: 1 } })],
  ["POST", "/emailer_campaigns/search", () => Response.json({ emailer_campaigns: [{ id: "sq1", name: "Novos leads", active: true, archived: false }], pagination: { total_entries: 1 } })],
  ["POST", "/emailer_campaigns/sq1/add_contact_ids", () => Response.json({ contacts: [{ id: "c1", first_name: "Ana", last_name: "Silva", name: "Ana Silva", title: "CTO", email: "ana@example.com", email_status: "verified", linkedin_url: null, organization_name: "Loja", city: "Campinas", country: "Brazil" }], skipped_contact_ids: { c2: "contacts_active_in_other_campaigns" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("x-api-key") === "fake-apollo-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Apollo on ${startFake().url}`);
