// Shared by the ldap nodes (ejected with them): one signed-in connection per call, always encrypted unless the connection
// says otherwise, and the directory's refusals mapped to the catalog's common codes.
import { Client } from "ldapts";

export type { Client };

export type Conn = {
  url?: string;
  bindDn?: string;
  password?: string;
  baseDn?: string;
  startTls?: boolean | string;
  ca?: string;
  allowPlain?: boolean | string;
};
export type Ctx = { connections?: { ldap?: Conn } };

const CONNECT_TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

const yes = (v: boolean | string | undefined) => v === true || v === "true";

export async function session<T>(ctx: Ctx, timeoutMs: number, work: (client: Client, baseDn: string) => Promise<T>): Promise<T> {
  const conn = ctx.connections?.ldap;
  // A bind with a name and no password succeeds in many directories, as nobody: an empty password is never sent.
  if (!conn?.url || !conn.bindDn || !conn.password || !conn.baseDn) throw new Error("the ldap connection needs the fields url, bindDn, password and baseDn");
  const secure = /^ldaps:\/\//i.test(conn.url);
  if (!secure && !/^ldap:\/\//i.test(conn.url)) throw new Error("the ldap connection's url starts with ldaps:// or ldap://");
  if (!secure && !yes(conn.startTls) && !yes(conn.allowPlain))
    throw new Error("the ldap connection would send its password in the clear: use ldaps://, or startTls (allowPlain only inside a private network)");
  const tlsOptions = conn.ca ? { ca: conn.ca.replaceAll("\\n", "\n") } : {};
  const client = new Client({ url: conn.url, connectTimeout: CONNECT_TIMEOUT_MS, timeout: timeoutMs, ...(secure && { tlsOptions }) });
  try {
    if (!secure && yes(conn.startTls)) await client.startTLS({ ...tlsOptions, servername: new URL(conn.url).hostname });
    await client.bind(conn.bindDn, conn.password);
    return await work(client, conn.baseDn);
  } catch (e) {
    throw failure(e);
  } finally {
    await client.unbind().catch(() => {});
  }
}

// Result codes of RFC 4511.
const CODES: Record<number, string> = {
  3: "timeout", 8: "unauthorized", 11: "quota_exceeded", 13: "forbidden", 32: "not_found", 34: "invalid_input", 48: "unauthorized", 49: "unauthorized", 50: "forbidden",
  51: "upstream_unavailable", 52: "upstream_unavailable",
};
const CERTIFICATE = /certificate|CERT_|SELF_SIGNED|ERR_TLS|altname/i;
const NETWORK = /^E[A-Z]+$|^ConnectionClosed/;

function failure(e: any): Error {
  const said = String(e?.message ?? "").replace(/\s+Code: 0x[0-9a-f]+$/i, "").trim();
  if (typeof e?.code === "number") return fail(CODES[e.code] ?? "provider_rejected", `the directory refused: ${said}`);
  if (CERTIFICATE.test(`${e?.code} ${said}`)) return new Error(`the directory's certificate is not trusted (${said}): the directory has to renew it, or the ldap connection's ca has to hold its authority's certificate`);
  if (NETWORK.test(String(e?.code)) || /timeout|timed out|connection|socket|closed/i.test(said)) return fail("upstream_unavailable", `the directory did not answer (${typeof e?.code === "string" ? e.code : said})`);
  return e; // one of ours, or a bug: an unexpected 500
}

// The ids of Active Directory, as its own tools write them.
function guid(b: Buffer): string {
  const h = (from: number, to: number, turned: boolean) => (turned ? Buffer.from(b.subarray(from, to)).reverse() : b.subarray(from, to)).toString("hex");
  return [h(0, 4, true), h(4, 6, true), h(6, 8, true), h(8, 10, false), h(10, 16, false)].join("-");
}
function sid(b: Buffer): string {
  const parts = Array.from({ length: (b.length - 8) / 4 }, (_, i) => b.readUInt32LE(8 + i * 4));
  return ["S", b[0], b.readUIntBE(2, 6), ...parts].join("-");
}
// Bytes that are no text and no id of these come out in base64.
export function textOf(name: string, value: string | Buffer): string {
  if (typeof value === "string") return value;
  if (/^objectGUID$/i.test(name) && value.length === 16) return guid(value);
  if (/^(objectSid|sIDHistory)$/i.test(name) && value.length >= 8 && value.length === 8 + value[1]! * 4) return sid(value);
  return value.toString("base64");
}
