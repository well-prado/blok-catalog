// The Salesforce REST API for the salesforce nodes: the connection, the versioned base path and Salesforce's error
// shape ([{message, errorCode, fields?}]). The access token travels only in the Authorization header.
import { type Answer, fail, refuse, send } from "./http.ts";

export { fail };
export type Conn = { instanceUrl?: string; accessToken?: string; apiVersion?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { salesforce?: Conn } };

export const DEFAULT_VERSION = "v62.0";
export const NAME = /^[A-Za-z][A-Za-z0-9_]{0,79}$/; // an sObject or field API name, custom (__c) included

export function connection(ctx: Ctx) {
  const conn = ctx.connections?.salesforce;
  if (!conn?.accessToken) throw new Error("the salesforce connection has no accessToken field");
  const root = conn.apiBase ?? conn.instanceUrl;
  if (!root) throw new Error("the salesforce connection has no instanceUrl field");
  const version = conn.apiVersion ?? DEFAULT_VERSION;
  if (!/^v\d{2,3}\.\d$/.test(version)) throw new Error(`the salesforce connection's apiVersion must look like ${DEFAULT_VERSION}`);
  return { root: root.replace(/\/+$/, ""), version, token: conn.accessToken };
}

function said(a: Answer): { text: string; codes: string[] } {
  const list = Array.isArray(a.body) ? a.body : a.body && typeof a.body === "object" ? [a.body] : [];
  const errs = list.filter((e: any) => e && (typeof e.message === "string" || typeof e.errorCode === "string"));
  if (!errs.length) return { text: `HTTP ${a.status}`, codes: [] };
  return {
    text: errs.map((e: any) => [e.errorCode, e.message].filter(Boolean).join(": ") + (e.fields?.length ? ` (${e.fields.join(", ")})` : "")).join("; "),
    codes: errs.map((e: any) => String(e.errorCode ?? "")),
  };
}

// One call to a path under the instance; answers the status and the body, or throws one of `declared`.
export async function call(ctx: Ctx, method: string, path: string, declared: readonly string[], body?: unknown): Promise<{ status: number; body: any }> {
  const { root, token } = connection(ctx);
  const a = await send(root + path, {
    method,
    headers: { authorization: `Bearer ${token}`, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (a.status >= 200 && a.status < 300) return { status: a.status, body: a.body };
  const { text, codes } = said(a);
  if (a.status === 300) throw fail("conflict", `Salesforce: more than one record has that external id (HTTP 300)`);
  if (codes.includes("REQUEST_LIMIT_EXCEEDED")) {
    // The daily API request limit is a quota; the concurrent long-request limit passes in seconds.
    if (/concurrent/i.test(text)) throw fail("rate_limited", `Salesforce: ${text} (HTTP ${a.status}; retry after a few seconds)`);
    throw fail("quota_exceeded", `Salesforce: ${text} (HTTP ${a.status})`);
  }
  if (codes.some((c) => c === "DUPLICATE_VALUE" || c === "DUPLICATE_EXTERNAL_ID") && declared.includes("conflict"))
    throw fail("conflict", `Salesforce: ${text} (HTTP ${a.status})`);
  refuse(a, text, declared);
}
