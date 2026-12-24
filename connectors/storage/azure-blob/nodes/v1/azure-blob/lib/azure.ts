// Shared by the azure-blob nodes: the connection, the blob URL, Shared Key signing, service SAS signing, the call with
// its timeout, and Azure's error answers mapped to the catalog's common codes (STANDARD.md).
import { createHmac } from "node:crypto";

export type Conn = {
  accountName?: string;
  accountKey?: string;
  sasToken?: string;
  container?: string;
  apiBase?: string;
  timeoutMs?: number;
};
export type Ctx = { connections?: { "azure-blob"?: Conn } };
export type Ready = { account: string; container: string; base: string; key?: string; sas?: string; timeoutMs: number };

export const VERSION = "2022-11-02"; // x-ms-version and the SAS sv
export const MAX_BYTES = 5 * 1024 * 1024; // STANDARD.md: 5 MB of data at most in contentBase64

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// The connection, checked. A missing credential is `unauthorized`; a missing account or container is a setup mistake.
export function ready(ctx: Ctx): Ready {
  const c = ctx.connections?.["azure-blob"] ?? {};
  if (!c.accountName) throw new Error("the azure-blob connection has no accountName field");
  if (!c.container) throw new Error("the azure-blob connection has no container field");
  if (!c.accountKey && !c.sasToken) throw fail("unauthorized", "the azure-blob connection has neither accountKey nor sasToken");
  const base = (c.apiBase ?? `https://${c.accountName}.blob.core.windows.net`).replace(/\/+$/, "");
  const sas = c.sasToken?.replace(/^\?/, "");
  return { account: c.accountName, container: c.container, base, key: c.accountKey, sas, timeoutMs: c.timeoutMs ?? 30_000 };
}

export function checkKey(key: unknown): string {
  if (typeof key !== "string" || key.length < 1 || key.length > 1024) throw fail("invalid_input", "key must be 1 to 1024 characters");
  return key;
}

export const blobPath = (r: Ready, key: string) =>
  `/${encodeURIComponent(r.container)}/${key.split("/").map(encodeURIComponent).join("/")}`;

const SIGNED = [
  "content-encoding", "content-language", "content-length", "content-md5", "content-type", "date",
  "if-modified-since", "if-match", "if-none-match", "if-unmodified-since", "range",
];

// Shared Key (https://learn.microsoft.com/rest/api/storageservices/authorize-with-shared-key): HMAC-SHA256 with the
// base64-decoded account key over the verb, the standard headers, the x-ms-* headers and the account + URL path.
export function sharedKey(account: string, accountKey: string, method: string, url: URL, headers: Record<string, string>) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const std = SIGNED.map((k) => (k === "content-length" && h[k] === "0" ? "" : (h[k] ?? "")));
  const ms = Object.keys(h).filter((k) => k.startsWith("x-ms-")).sort().map((k) => `${k}:${h[k]!.trim()}\n`).join("");
  const params = [...new Set([...url.searchParams.keys()].map((k) => k.toLowerCase()))].sort();
  const query = params.map((k) => `\n${k}:${url.searchParams.getAll(k).sort().join(",")}`).join("");
  const toSign = [method, ...std].join("\n") + "\n" + ms + `/${account}${url.pathname}` + query;
  const sig = createHmac("sha256", Buffer.from(accountKey, "base64")).update(toSign, "utf8").digest("base64");
  return `SharedKey ${account}:${sig}`;
}

// A service SAS for one blob, version 2020-12-06 and later
// (https://learn.microsoft.com/rest/api/storageservices/create-service-sas).
export function serviceSas(r: Ready & { key: string }, blob: string, p: { permissions: string; expiry: string; contentType?: string }) {
  const protocol = r.base.startsWith("https:") ? "https" : "https,http";
  const resource = `/blob/${r.account}/${r.container}/${blob}`;
  const fields = [p.permissions, "", p.expiry, resource, "", "", protocol, VERSION, "b", "", "", "", "", "", "", p.contentType ?? ""];
  const sig = createHmac("sha256", Buffer.from(r.key, "base64")).update(fields.join("\n"), "utf8").digest("base64");
  const q = new URLSearchParams({ sv: VERSION, se: p.expiry, sr: "b", sp: p.permissions, spr: protocol });
  if (p.contentType) q.set("rsct", p.contentType);
  q.set("sig", sig);
  return q.toString();
}

// One request to the blob, signed with the account key or carrying the connection's SAS token. A lost connection is
// `upstream_unavailable`, no answer in time is `timeout`; the message never carries the URL (a SAS token is in it).
export async function call(r: Ready, method: string, blob: string, what: string, extra: Record<string, string> = {}, body?: Uint8Array<ArrayBuffer>) {
  const url = new URL(r.base + blobPath(r, blob));
  if (!r.key && r.sas) url.search = r.sas;
  const headers: Record<string, string> = { "x-ms-date": new Date().toUTCString(), "x-ms-version": VERSION, ...extra };
  if (body) headers["content-length"] = String(body.byteLength);
  if (r.key) headers.authorization = sharedKey(r.account, r.key, method, url, headers);
  try {
    return await fetch(url, { method, headers, body, signal: AbortSignal.timeout(r.timeoutMs) });
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Azure Blob Storage did not answer ${what} in ${r.timeoutMs} ms`);
    throw fail("upstream_unavailable", `Azure Blob Storage did not answer ${what} (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
}

// Azure answers <Error><Code>BlobNotFound</Code><Message>…</Message></Error>.
export async function failure(res: Response, what: string) {
  const text = await res.text().catch(() => "");
  const code = /<Code>([^<]*)<\/Code>/.exec(text)?.[1] ?? res.headers.get("x-ms-error-code") ?? `HTTP ${res.status}`;
  const said = /<Message>([^<]*)<\/Message>/.exec(text)?.[1]?.split("\n")[0]?.trim();
  const message = `Azure refused ${what} (${code})${said ? `: ${said}` : ""}`;
  const s = res.status;
  if (s === 429 || (s === 503 && code === "ServerBusy")) return fail("rate_limited", message);
  if (s >= 500) return fail("upstream_unavailable", message);
  if (s === 401 || code === "AuthenticationFailed" || code === "InvalidAuthenticationInfo") return fail("unauthorized", message);
  if (s === 403) return fail("forbidden", message);
  if (s === 404) return fail("not_found", message);
  return fail("invalid_input", message);
}

// The bytes of a put: contentBase64 or body, exactly one, 5 MB at most.
export function payload(input: { contentBase64?: unknown; body?: unknown; contentType?: unknown }) {
  const { contentBase64: b64, body } = input;
  if ((b64 === undefined) === (body === undefined)) throw fail("invalid_input", "give exactly one of contentBase64 or body");
  let bytes: Buffer;
  if (b64 !== undefined) {
    if (typeof b64 !== "string" || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64))
      throw fail("invalid_input", "contentBase64 is not base64");
    bytes = Buffer.from(b64, "base64");
  } else {
    if (typeof body !== "string") throw fail("invalid_input", "body must be a string");
    bytes = Buffer.from(body, "utf8");
  }
  if (bytes.byteLength > MAX_BYTES) throw fail("invalid_input", `the object is ${bytes.byteLength} bytes; at most ${MAX_BYTES}`);
  const fallback = b64 !== undefined ? "application/octet-stream" : "text/plain; charset=utf-8";
  const contentType = typeof input.contentType === "string" && input.contentType ? input.contentType : fallback;
  return { bytes: new Uint8Array(bytes), contentType };
}
