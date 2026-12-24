// hubspot/get-contact@1: reads one contact by id, or by email (GET /crm/v3/objects/contacts/{id}?idProperty=email).
// Reads only.

type Input = { id?: string; email?: string; properties?: string[] };
type Ctx = { connections?: { hubspot?: Conn } };
type Output = { id: string; properties: unknown; createdAt?: string; updatedAt?: string; archived?: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.hubspot;
  if (!conn?.token) throw new Error("the hubspot connection has no token field");
  const key = input.id ?? input.email ?? "";
  const q = new URLSearchParams();
  if (input.id === undefined) q.set("idProperty", "email");
  if (input.properties?.length) q.set("properties", input.properties.join(","));
  const path = `/crm/v3/objects/contacts/${encodeURIComponent(key)}${q.size ? `?${q}` : ""}`;
  const c = await hubspot(conn, "GET", path);
  return { id: String(c.id), properties: c.properties ?? {}, createdAt: c.createdAt, updatedAt: c.updatedAt, archived: c.archived };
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
