// RD Station Marketing's API (api.rd.services) for the rdstation nodes: the connection, the base URL and RD's error
// shapes ({errors: {error_type, error_message}}, a list of them, or a map of field to such a list).
import { type Answer, fail, refuse, send } from "./http.ts";

export { fail };
export type Conn = { apiKey?: string; accessToken?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { rdstation?: Conn } };

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const base = (conn: Conn) => (conn.apiBase ?? "https://api.rd.services").replace(/\/+$/, "");

export function connection(ctx: Ctx, field: "apiKey" | "accessToken"): Conn {
  const conn = ctx.connections?.rdstation;
  if (!conn?.[field]) throw new Error(`the rdstation connection has no ${field} field`);
  return conn;
}

// Every error_type/error_message RD put in its answer, wherever it nested them.
function said(a: Answer): string {
  const out: string[] = [];
  const walk = (v: any, field?: string) => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, field));
    if (typeof v.error_type === "string" || typeof v.error_message === "string") {
      out.push([field, v.error_type, v.error_message].filter(Boolean).join(": "));
      return;
    }
    for (const [k, x] of Object.entries(v)) walk(x, k === "errors" ? field : k);
  };
  walk(a.body?.errors ?? a.body);
  return out.length ? out.join("; ") : `HTTP ${a.status}`;
}

export async function call(url: string, init: RequestInit, declared: readonly string[]): Promise<any> {
  const a = await send(url, init);
  if (a.status >= 200 && a.status < 300) return a.body;
  refuse(a, said(a), declared);
}
