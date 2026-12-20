// A fake Zendesk Support API (POST /api/v2/tickets.json) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and credentials: bind them as the zendesk connection's apiBase, email, apiToken)
// Answers follow Zendesk's documented shapes: 201 {ticket, audit}, errors {error, description, details?}, and the
// Idempotency-Key behaviour: the same key and payload answer the first ticket again with x-idempotency-lookup: hit; the
// same key with another payload is a 400 IdempotentRequestError.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_EMAIL = "agent@example.com";
export const FAKE_TOKEN = "fake-zendesk-api-token";
export const FAKE_OAUTH = "fake-zendesk-oauth-token";
export const FAKE_TIME = "2026-12-20T12:00:00Z";

const refuse = (status: number, error: string, description: string, details?: unknown) =>
  Response.json({ error, description, details }, { status });

export function startFakeZendesk() {
  let nextId = 35436;
  const seen = new Map<string, { payload: string; ticket: any }>();
  const fake = startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/api/v2/tickets.json") return refuse(404, "InvalidEndpoint", "Not found");
    const auth = req.headers.get("authorization") ?? "";
    const ok = auth === `Basic ${btoa(`${FAKE_EMAIL}/token:${FAKE_TOKEN}`)}` || auth === `Bearer ${FAKE_OAUTH}`;
    if (!ok) return Response.json({ error: "Couldn't authenticate you" }, { status: 401 });
    const ticket = req.body?.ticket;
    const key = req.headers.get("idempotency-key");
    const payload = JSON.stringify(req.body);
    if (key && seen.has(key)) {
      const first = seen.get(key)!;
      if (first.payload !== payload) return refuse(400, "IdempotentRequestError", "Request parameters do not match original request");
      return Response.json({ ticket: first.ticket }, { status: 201, headers: { "x-idempotency-lookup": "hit" } });
    }
    const empty = !ticket?.comment?.body && !ticket?.comment?.html_body;
    if (!ticket?.subject || empty)
      return refuse(422, "RecordInvalid", "Record validation errors", { base: [{ description: "Description: cannot be blank", error: "BlankValue" }] });
    const id = nextId++;
    const made = {
      id,
      url: `${fake.url}/api/v2/tickets/${id}.json`,
      subject: ticket.subject,
      status: "new",
      priority: ticket.priority ?? null,
      type: ticket.type ?? null,
      tags: ticket.tags ?? [],
      external_id: ticket.external_id ?? null,
      created_at: FAKE_TIME,
    };
    if (key) seen.set(key, { payload, ticket: made });
    return Response.json({ ticket: made, audit: { id: id * 10, ticket_id: id } }, { status: 201, headers: key ? { "x-idempotency-lookup": "miss" } : {} });
  });
  return fake;
}

if (import.meta.main) {
  const fake = startFakeZendesk();
  console.log(`fake Zendesk on ${fake.url}  (email: ${FAKE_EMAIL}, apiToken: ${FAKE_TOKEN}, oauthToken: ${FAKE_OAUTH})`);
}
