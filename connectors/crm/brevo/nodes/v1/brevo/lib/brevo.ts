// Brevo's API v3 for the brevo nodes: the connection, the base URL and Brevo's error shape ({code, message}).
// The API key travels only in the api-key header, never in an error message.
import { type Answer, fail, refuse, send } from "./http.ts";

export { fail };
export type Conn = { apiKey?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { brevo?: Conn } };

export const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function connection(ctx: Ctx): { base: string; apiKey: string } {
  const conn = ctx.connections?.brevo;
  if (!conn?.apiKey) throw new Error("the brevo connection has no apiKey field");
  return { base: (conn.apiBase ?? "https://api.brevo.com").replace(/\/+$/, ""), apiKey: conn.apiKey };
}

const said = (a: Answer) =>
  typeof a.body?.message === "string" ? [a.body.code, a.body.message].filter(Boolean).join(": ") : `HTTP ${a.status}`;

// One POST; answers the status and body on a 2xx, else throws one of `declared`.
export async function post(ctx: Ctx, path: string, body: unknown, declared: readonly string[]): Promise<{ status: number; body: any }> {
  const { base, apiKey } = connection(ctx);
  const a = await send(base + path, {
    method: "POST",
    headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (a.status >= 200 && a.status < 300) return { status: a.status, body: a.body };
  // Brevo answers an existing contact (without updateEnabled) as 400 duplicate_parameter.
  if (a.body?.code === "duplicate_parameter" && declared.includes("conflict")) throw fail("conflict", `Brevo: ${said(a)} (HTTP ${a.status})`);
  if (a.body?.code === "not_enough_credits" && declared.includes("quota_exceeded")) throw fail("quota_exceeded", `Brevo: ${said(a)} (HTTP ${a.status})`);
  refuse(a, said(a), declared);
}
