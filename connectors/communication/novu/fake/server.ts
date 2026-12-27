// A fake Novu API (events, notifications, workflows) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the novu connection)
// Like Novu 3.21, it sends a second event with the same transactionId again. `next` says how the next e-mails end.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_API_KEY = "nv_fake_key";
type Detail = { detail: string; raw?: string };
type End = { status: string; executionDetails: Detail[] };
const picked = { detail: "Email provider was selected for the step" };
export const ENDS = {
  sent: { status: "completed", executionDetails: [picked, { detail: "Message sent", raw: '{"id":"re_1"}' }] },
  refused: { status: "failed", executionDetails: [picked, { detail: "Unexpected provider error", raw: '{"message":"The domain is not verified"}' }] },
  unanswered: { status: "failed", executionDetails: [picked, { detail: "Unexpected provider error", raw: '{"message":"The provider did not answer in time"}' }] },
  noProvider: { status: "failed", executionDetails: [{ detail: "Subscriber does not have an active integration" }] },
  delayed: { status: "delayed", executionDetails: [] },
  skipped: { status: "skipped", executionDetails: [] },
} satisfies Record<string, End>;

export function startFakeNovu() {
  let workflows = new Set<string>();
  let events: { key: string; end: End }[] = [];
  let next: End = ENDS.sent;
  const refuse = (statusCode: number, message: string) => Response.json({ statusCode, message, ctx: {} }, { status: statusCode });
  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `ApiKey ${FAKE_API_KEY}`) return refuse(401, "API Key not found");
    if (req.method === "POST" && req.path === "/v1/events/trigger") {
      if (!workflows.has(req.body.name)) return refuse(422, "workflow_not_found");
      events.push({ key: req.body.transactionId, end: next });
      return Response.json({ data: { acknowledged: true, status: "processed", transactionId: req.body.transactionId } }, { status: 201 });
    }
    if (req.method === "GET" && req.path === "/v1/notifications") {
      const found = events.filter((e) => e.key === req.query.get("transactionId"));
      return Response.json({ data: found.map(({ end }) => ({ jobs: [{ type: "trigger", status: "completed" }, { type: "email", ...end }] })) });
    }
    if (req.method === "POST" && req.path === "/v2/workflows") {
      const taken = workflows.has(req.body.workflowId);
      const workflowId = taken ? `${req.body.workflowId}-a1b2` : req.body.workflowId;
      workflows.add(workflowId);
      return Response.json({ data: { workflowId } }, { status: 201 });
    }
    if (req.method === "DELETE" && req.path.startsWith("/v2/workflows/")) {
      workflows.delete(req.path.slice("/v2/workflows/".length));
      return new Response(null, { status: 204 });
    }
    return refuse(404, "Not Found");
  });
  return {
    ...fake,
    workflows: () => [...workflows],
    addWorkflow: (id: string) => void workflows.add(id),
    next: (end: End) => void (next = end),
    reset: () => {
      fake.reset();
      workflows = new Set();
      events = [];
      next = ENDS.sent;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeNovu();
  console.log(`fake Novu on ${fake.url}  (apiKey ${FAKE_API_KEY})`);
}
