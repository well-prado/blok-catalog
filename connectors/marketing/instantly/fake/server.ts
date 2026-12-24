// A fake Instantly on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the instantly connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ statusCode: status, error: "Refused", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/v2/leads/add", () => Response.json({ status: "success", total_sent: 1, leads_uploaded: 1, in_blocklist: 0, blocklist_used: null, duplicated_leads: 0, skipped_count: 0, invalid_email_count: 0, incomplete_count: 0, duplicate_email_count: 0, remaining_in_plan: 99, created_leads: [{ index: 0, id: "l1", email: "ana@example.com" }] })],
  ["POST", "/api/v2/leads/list", () => Response.json({ items: [{ id: "l1", email: "ana@example.com", first_name: "Ana", last_name: "Silva", company_name: "Loja", campaign: "cp1", status: 1, email_open_count: 2, email_reply_count: 1, email_click_count: 0 }], next_starting_after: "l1" })],
  ["PATCH", "/api/v2/leads/l1", () => Response.json({ ...{ id: "l1", email: "ana@example.com", first_name: "Ana", last_name: "Silva", company_name: "Loja", campaign: "cp1", status: 1, email_open_count: 2, email_reply_count: 1, email_click_count: 0 }, lt_interest_status: 1 })],
  ["DELETE", "/api/v2/leads/l1", () => Response.json({ id: "l1", email: "ana@example.com", first_name: "Ana", last_name: "Silva", company_name: "Loja", campaign: "cp1", status: 1, email_open_count: 2, email_reply_count: 1, email_click_count: 0 })],
  ["GET", "/api/v2/campaigns", () => Response.json({ items: [{ id: "cp1", name: "Novos", status: 1 }] })],
  ["POST", "/api/v2/campaigns/cp1/pause", () => Response.json({ id: "cp1", status: 2 })],
  ["POST", "/api/v2/campaigns/cp1/activate", () => Response.json({ id: "cp1", status: 1 })],
  ["GET", "/api/v2/campaigns/analytics", () => Response.json([{ campaign_name: "Novos", campaign_id: "cp1", campaign_status: 1, leads_count: 9, contacted_count: 8, emails_sent_count: 20, open_count: 5, reply_count: 2, link_click_count: 1, bounced_count: 0, unsubscribed_count: 1 }])],
  ["GET", "/api/v2/emails", () => Response.json({ items: [{ id: "e1", thread_id: "th1", subject: "Re: Oi", from_address_email: "ana@example.com", to_address_email_list: "eu@loja.com", body: { text: "Quero" }, lead: "ana@example.com", campaign_id: "cp1", eaccount: "eu@loja.com", timestamp_email: "2026-02-02T02:40:00.000Z" }] })],
  ["POST", "/api/v2/emails/reply", () => Response.json({ id: "e2" })],
  ["POST", "/api/v2/email-verification", () => Response.json({ status: "success", email: "ana@example.com", verification_status: "pending", catch_all: "pending" })],
  ["GET", "/api/v2/email-verification/*", () => Response.json({ status: "success", email: "ana@example.com", verification_status: "verified", catch_all: false })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-instantly-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Instantly on ${startFake().url}`);
