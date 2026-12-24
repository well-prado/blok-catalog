// A fake Mailchimp on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/campaigns.ts   (prints its URL; bind it as the mailchimp connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ type: "about:blank", title: "Refused", status, detail: message, instance: "x" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["DELETE", "/3.0/lists/l1/members/cdb9d6a1dddc375a09cc83e3001598dc", () => new Response(null, { status: 204 })],
  ["GET", "/3.0/lists", () => Response.json({ lists: [{ id: "l1", name: "News", stats: { member_count: 10, unsubscribe_count: 1 } }] })],
  ["POST", "/3.0/campaigns", () => Response.json({ id: "k1", archive_url: "https://mailchi.mp/x" })],
  ["PUT", "/3.0/campaigns/k1/content", () => Response.json({ html: "<p>Hi</p>" })],
  ["POST", "/3.0/campaigns/k1/actions/send", () => new Response(null, { status: 204 })],
  ["GET", "/3.0/reports/k1", () => Response.json({ emails_sent: 100, opens: { unique_opens: 40, open_rate: 0.4 }, clicks: { unique_subscriber_clicks: 10, click_rate: 0.1 }, bounces: { hard_bounces: 1, soft_bounces: 2 }, unsubscribed: 1, abuse_reports: 0, send_time: "2026-12-01T00:00:00Z" })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic YW55OmZha2UtYXBpa2V5LXVzMjE=";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Mailchimp on ${startFake().url}`);
