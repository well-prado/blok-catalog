// hubspot/upsert-contact@1: creates or updates the contact with this email (CRM v3 batch upsert, idProperty email).
// The token comes only from the step's `hubspot` connection. Upserting the same values again leaves the same contact,
// so a replayed step simply upserts again.

type Input = { email: string; properties?: Record<string, unknown> };
type Ctx = { connections?: { hubspot?: Conn } };
type Output = { status: "created" | "updated"; id: string; email: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.hubspot;
  if (!conn?.token) throw new Error("the hubspot connection has no token field");
  const inputs = [{ idProperty: "email", id: input.email, properties: input.properties ?? {} }];
  const out = await hubspot(conn, "POST", "/crm/v3/objects/contacts/batch/upsert", { inputs });
  const r = out?.results?.[0];
  // A 207 Multi-Status lists the input under errors instead of results.
  if (!r) throw fail("hubspot_refused", out?.errors?.[0]?.message ?? "HubSpot upserted nothing");
  return { status: r.new ? "created" : "updated", id: String(r.id), email: input.email };
}

type Conn = { token?: string; apiBase?: string };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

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
    throw fail("hubspot_unreachable", `HubSpot did not answer (${e?.code ?? e?.name})${maybe}`);
  }
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {}
  if (res.ok) return data;
  const said = typeof data?.message === "string" ? data.message : `HTTP ${res.status}`;
  if (res.status === 401) throw fail("hubspot_unauthorized", said);
  if (res.status === 404) throw fail("hubspot_not_found", said);
  if (res.status === 429) throw fail("hubspot_rate_limited", said); // HubSpot's message names the limit hit
  if (res.status < 500) throw fail("hubspot_refused", said);
  throw fail("hubspot_unreachable", `${said}${maybe}`);
}
