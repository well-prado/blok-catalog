// The Pipedrive API v2 for the pipedrive nodes: the connection, the base URL and Pipedrive's error shape.
// The API token travels only in the x-api-token header, never in an error message.
import { type Answer, fail, refuse, send } from "./http.ts";

export { fail };
export type Conn = { apiToken?: string; companyDomain?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { pipedrive?: Conn } };

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function base(conn: Conn) {
  if (conn.apiBase) return conn.apiBase.replace(/\/+$/, "");
  if (conn.companyDomain) {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(conn.companyDomain)) throw new Error("the pipedrive connection's companyDomain must be the subdomain alone (acme for acme.pipedrive.com)");
    return `https://${conn.companyDomain}.pipedrive.com`;
  }
  return "https://api.pipedrive.com";
}

// Checks the connection before anything is sent: a missing token is a configuration error (no code), not a business one.
export function connection(ctx: Ctx): Conn & { apiToken: string } {
  const conn = ctx.connections?.pipedrive;
  if (!conn?.apiToken) throw new Error("the pipedrive connection has no apiToken field");
  return conn as Conn & { apiToken: string };
}

const said = (a: Answer) =>
  typeof a.body?.error === "string" && a.body.error ? a.body.error : `HTTP ${a.status}`;

type Send = { query?: Record<string, string | number | boolean | undefined>; body?: unknown };

// One call; answers Pipedrive's `data` on success, else throws one of `declared`.
export const call = async (ctx: Ctx, method: string, path: string, declared: readonly string[], opts: Send = {}) =>
  (await answer(ctx, method, path, declared, opts))?.data ?? null;

// A page of a list: its items and the cursor of the next page, null on the last.
export async function list(ctx: Ctx, path: string, declared: readonly string[], query: Send["query"]) {
  const body = await answer(ctx, "GET", path, declared, { query });
  return { data: body?.data, cursor: (body?.additional_data?.next_cursor ?? null) as string | null };
}

async function answer(
  ctx: Ctx,
  method: string,
  path: string,
  declared: readonly string[],
  opts: Send,
): Promise<any> {
  const conn = connection(ctx);
  const url = new URL(base(conn) + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  const a = await send(url.toString(), {
    method,
    headers: { "x-api-token": conn.apiToken, accept: "application/json", ...(opts.body === undefined ? {} : { "content-type": "application/json" }) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  if (a.status >= 200 && a.status < 300 && a.body?.success !== false) return a.body;
  refuse(a, said(a), declared);
}

// Drops undefined values, so Pipedrive never sees a key the step did not give.
export const defined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

// API v2 takes custom fields (40-character keys) in custom_fields; anything else in `fields` is a field of Pipedrive's own.
export function ownAndCustom(fields: Record<string, unknown> = {}) {
  const custom = Object.entries(fields).filter(([k]) => /^[0-9a-f]{40}$/.test(k));
  const own = Object.entries(fields).filter(([k]) => !/^[0-9a-f]{40}$/.test(k));
  return { ...Object.fromEntries(own), custom_fields: custom.length ? Object.fromEntries(custom) : undefined };
}
