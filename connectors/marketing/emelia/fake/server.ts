// A fake Emelia on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the emelia connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/lists/list", () => Response.json({ items: [{ _id: "66f1c0ffee5a7d3b2c4e8a10", name: "CTOs", numberOfContacts: 10, numberOfEmails: 8 }], total: 1, page: 1, pageSize: 50, totalLeads: 10 })],
  ["POST", "/lists/list/66f1c0ffee5a7d3b2c4e8a10/contacts", () => Response.json({ success: true, leadId: "l1", companyId: "c1", duplicate: false, updated: false, createdCustomVariables: [] })],
  ["GET", "/lists/list/66f1c0ffee5a7d3b2c4e8a10/rows", () => Response.json({ items: [{ id: "l1", rowKind: "lead", firstName: "Ana", email: "ana@example.com", company: { companyName: "Acme" } }], total: 1, page: 1, pageSize: 50 })],
  ["GET", "/advanced/campaigns", () => Response.json({ success: true, campaigns: [{ _id: "66f1c0ffee5a7d3b2c4e8a10", name: "Q4", status: "RUNNING", createdAt: "2026-10-01T08:00:00.000Z" }] })],
  ["POST", "/advanced/campaign/contacts", () => Response.json({ success: true, contactId: "k1" })],
  ["POST", "/advanced/campaigns/66f1c0ffee5a7d3b2c4e8a10/start", () => Response.json({ success: true })],
  ["POST", "/advanced/campaigns/66f1c0ffee5a7d3b2c4e8a10/pause", () => Response.json({ success: true })],
  ["GET", "/stats/advanced", () => Response.json({ global: { contacts: 250, contacted: 240, replied: 18, invited: 100, accepted: 41, sent: 240, opened: 96, clicked: 21, bounced: 3, unsubscribed: 2 }, steps: [] })],
  ["POST", "/tools/find/email", () => Response.json({ success: true, jobId: "j1" })],
  ["POST", "/tools/verify/email", () => Response.json({ success: true, jobId: "j2" })],
  ["GET", "/tools/find/email/j1", () => Response.json({ success: true, data: { _id: "j1", status: "done", email: "john@acme.com", qualification: "valid" } })],
  ["GET", "/tools/verify/email/j1", () => Response.json({ success: true, data: { _id: "j1", status: "done", email: "john@acme.com", qualification: "valid" } })],
  ["POST", "/emails/blacklists/contact", () => Response.json({ success: true })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "fake-emelia-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Emelia on ${startFake().url}`);
