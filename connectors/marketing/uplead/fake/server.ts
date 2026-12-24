// A fake UpLead on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the uplead connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { type: "fake", message } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/company-search", () => Response.json({ data: { id: "c1", company_name: "Acme", domain: "acme.com", city: "Austin", country: "United States", phone_number: "+1 512", employees: "51-200", revenue: "", industry: "Software", linkedin_url: "https://www.linkedin.com/company/acme", logo: "https://logo.uplead.com/acme.com" }, userInfo: { availableCredits: 100 } })],
  ["POST", "/person-search", () => Response.json({ data: { id: "p1", first_name: "Ada", last_name: "Lovelace", title: "Engineer", email: "ada@acme.com", email_status: "valid", phone_number: "", linkedin_url: "" }, userInfo: { availableCredits: 99 } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-uplead-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake UpLead on ${startFake().url}`);
