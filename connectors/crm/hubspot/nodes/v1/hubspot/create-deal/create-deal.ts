// hubspot/create-deal@1: creates a deal, optionally associated with a contact (POST /crm/v3/objects/deals).
// HubSpot takes no idempotency key, so a step that has started before (ctx.stepStarts > 1: a crash or timeout after it
// began) creates nothing and answers maybe_created.

type Input = { properties: { dealname: string } & Record<string, unknown>; contactId?: string };
type Ctx = { stepStarts?: number | null; connections?: { hubspot?: Conn } };
type Output = { status: "created" | "maybe_created"; id?: string; createdAt?: string };

const DEAL_TO_CONTACT = 3; // HubSpot-defined association type

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.hubspot;
  if (!conn?.token) throw new Error("the hubspot connection has no token field");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const associations = input.contactId
    ? [{ to: { id: input.contactId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: DEAL_TO_CONTACT }] }]
    : undefined;
  const deal = await hubspot(conn, "POST", "/crm/v3/objects/deals", { properties: input.properties, associations }, "; the deal may have been created");
  return { status: "created", id: String(deal.id), createdAt: deal.createdAt };
}

type Conn = { token?: string; apiBase?: string };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// A refused request's HTTP status as the catalog's common code (STANDARD.md).
const refusedCode = (status: number) =>
  status === 400 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 403 ? "forbidden"
  : status === 404 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : "provider_rejected";

// One HubSpot API call. A failure becomes a declared code; no message carries the token.
async function hubspot(conn: Conn, method: string, path: string, body?: unknown, maybe = ""): Promise<any> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${(conn.apiBase ?? "https://api.hubapi.com").replace(/\/+$/, "")}${path}`, {
      method,
      headers: { authorization: `Bearer ${conn.token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `HubSpot did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {}
  if (res.ok) return data;
  const said = typeof data?.message === "string" ? data.message : `HTTP ${res.status}`;
  if (res.status === 401) throw fail("unauthorized", said);
  if (res.status === 404) throw fail("not_found", said);
  if (res.status === 429) throw fail("rate_limited", said); // HubSpot's message names the limit hit
  if (res.status < 500) throw fail(refusedCode(res.status), said);
  throw fail("upstream_unavailable", `${said}${maybe}`);
}
